import "dotenv/config";
import pg from "pg";
import { parse } from "dotenv";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
if (
  process.env.ALLOW_DEMO_SEED !== "true" ||
  process.env.NODE_ENV === "production"
)
  throw Error("Use a disposable seeded development database");
const runtime = new pg.Client({ connectionString: process.env.DATABASE_URL });
const admin = new pg.Client({
  connectionString: parse(await readFile(".env.admin")).MIGRATION_DATABASE_URL,
});
await runtime.connect();
await admin.connect();
const evidenceDir =
  process.env.VERIFICATION_EVIDENCE_DIR ?? "docs/evidence/phase2.2";
if (!/^docs\/evidence\/[a-zA-Z0-9._-]+$/.test(evidenceDir))
  throw Error("Evidence must stay under docs/evidence");
const checks = [];
async function rejects(name, sql, params, code = "P0001") {
  await admin.query("BEGIN");
  try {
    await admin.query(sql, params);
    checks.push({ name, pass: false, actual: "Write accepted" });
  } catch (e) {
    checks.push({ name, pass: e.code === code, actual: e.code });
  } finally {
    await admin.query("ROLLBACK");
  }
}
try {
  const role = (
    await runtime.query(
      "SELECT current_user AS name,rolsuper,rolcreatedb,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=current_user",
    )
  ).rows[0];
  checks.push({
    name: "Non-administrative runtime",
    pass:
      !role.rolsuper &&
      !role.rolcreatedb &&
      !role.rolcreaterole &&
      !role.rolbypassrls,
  });
  const permissions = (
    await runtime.query(
      `SELECT has_schema_privilege(current_user,'public','CREATE') AS ddl, has_table_privilege(current_user,'"StockMovement"','TRUNCATE') AS truncate, has_column_privilege(current_user,'"StockLot"','unitCost','UPDATE') AS cost_update`,
    )
  ).rows[0];
  checks.push({
    name: "Runtime privilege boundaries",
    pass: Object.values(permissions).every((v) => v === false),
  });
  const m = (
    await admin.query(
      'SELECT * FROM "StockMovement" ORDER BY "createdAt" LIMIT 1',
    )
  ).rows[0];
  const other = (
    await admin.query('SELECT id FROM "Product" WHERE id<>$1 LIMIT 1', [
      m.productId,
    ])
  ).rows[0];
  await rejects(
    "Lot cost immutable even for migration identity",
    'UPDATE "StockLot" SET "unitCost"="unitCost"+1 WHERE id=$1',
    [m.lotId],
  );
  await rejects(
    "Lot product immutable even for migration identity",
    'UPDATE "StockLot" SET "productId"=$1 WHERE id=$2',
    [other.id, m.lotId],
  );
  await rejects(
    "Cross-product movement rejected by trigger",
    `INSERT INTO "StockMovement" (id,"productId","lotId","from","to",quantity,kind,"sourceId",reason,"actorId","postingKey") VALUES ($1,$2,$3,'WAREHOUSE','EXTERNAL',1,'AUDIT',$1,'Rollback test',$4,$1)`,
    [randomUUID(), other.id, m.lotId, m.actorId],
  );
  const completed = (
    await admin.query(`SELECT id FROM "Trip" WHERE status='COMPLETED' LIMIT 1`)
  ).rows[0];
  await rejects(
    "Completed trip database guard",
    `UPDATE "Trip" SET status='LOADED' WHERE id=$1`,
    [completed.id],
  );
  const r = (
    await admin.query('SELECT "purchaseItemId" FROM "GoodsReceipt" LIMIT 1')
  ).rows[0];
  await rejects(
    "Posted purchase source cost immutable",
    'UPDATE "PurchaseItem" SET rate=rate+1 WHERE id=$1',
    [r.purchaseItemId],
  );
  const migrations = (
    await admin.query(
      'SELECT migration_name,checksum,finished_at FROM "_prisma_migrations" WHERE rolled_back_at IS NULL ORDER BY migration_name',
    )
  ).rows;
  for (const m of migrations) {
    m.matches =
      createHash("sha256")
        .update(
          await readFile(
            "prisma/migrations/" + m.migration_name + "/migration.sql",
          ),
        )
        .digest("hex") === m.checksum;
    delete m.checksum;
  }
  checks.push({
    name: "Applied migration checksums",
    pass: migrations.every((m) => m.matches && m.finished_at),
  });
  const balances = (
    await runtime.query(
      `WITH b AS (SELECT "productId","lotId","to" AS bucket,quantity,"costAmount" AS cost FROM "StockMovement" UNION ALL SELECT "productId","lotId","from",-quantity,-"costAmount" FROM "StockMovement") SELECT "productId","lotId",bucket,sum(quantity)::text AS qty,sum(cost)::text AS cost FROM b WHERE bucket<>'EXTERNAL' GROUP BY 1,2,3 HAVING sum(quantity)<0 OR sum(cost)<0 OR (sum(quantity)=0 AND sum(cost)<>0)`,
    )
  ).rows;
  checks.push({
    name: "Every lot/bucket has nonnegative quantity and cost; empty buckets carry zero cost",
    pass: balances.length === 0,
  });
  const available = (
    await runtime.query(
      `WITH w AS (SELECT "productId",sum(CASE WHEN "to"='WAREHOUSE' THEN quantity ELSE 0 END)-sum(CASE WHEN "from"='WAREHOUSE' THEN quantity ELSE 0 END) AS qty FROM "StockMovement" GROUP BY 1), r AS (SELECT "productId",sum(quantity) AS qty FROM "StockReservation" GROUP BY 1) SELECT w."productId" FROM w LEFT JOIN r USING ("productId") WHERE w.qty-COALESCE(r.qty,0)<0`,
    )
  ).rows;
  checks.push({
    name: "No negative available inventory after reservations",
    pass: available.length === 0,
  });
  const receiptCosts = (
    await runtime.query(
      `SELECT i.id FROM "PurchaseItem" i JOIN "GoodsReceipt" r ON r."purchaseItemId"=i.id GROUP BY i.id,i.rate HAVING sum(r."allocatedCost")<>round(sum(r.quantity)*i.rate,2)`,
    )
  ).rows;
  checks.push({
    name: "All cumulative receipt cost allocations reconcile to purchase-line rates",
    pass: receiptCosts.length === 0,
  });
  const mismatches = (
    await runtime.query(
      `SELECT m.id FROM "StockMovement" m JOIN "StockLot" l ON l.id=m."lotId" WHERE m."productId"<>l."productId"`,
    )
  ).rows;
  checks.push({
    name: "No persisted product/lot mismatches",
    pass: mismatches.length === 0,
  });
  const legacyKg = (
    await runtime.query(
      `SELECT d.id,d.delivered,d."measuredWeightKg",p.code FROM "DeliveryConfirmation" d JOIN "DispatchItem" l ON l.id=d."dispatchItemId" JOIN "SalesOrderItem" i ON i.id=l."orderItemId" JOIN "Product" p ON p.id=i."productId" WHERE p.unit='KG' AND d."measuredWeightKg"<>d.delivered`,
    )
  ).rows;
  const legacyLoss = (
    await runtime.query(
      `SELECT x.id,x."deliveryId",x.quantity,u.role,p.code FROM "DeliveryDiscrepancy" x JOIN "User" u ON u.id=x."resolvedBy" JOIN "DeliveryConfirmation" d ON d.id=x."deliveryId" JOIN "DispatchItem" l ON l.id=d."dispatchItemId" JOIN "SalesOrderItem" i ON i.id=l."orderItemId" JOIN "Product" p ON p.id=i."productId" WHERE x.kind='LOST' AND u.role<>'OWNER'`,
    )
  ).rows;
  const historicalControls = (
    await runtime.query(`
   SELECT c.kind,c."sourceId",c.origin,e.id AS "exceptionId",r.decision,r.status,b."invoiceReady",b."authoritativeDelivered"
   FROM "HistoricalExceptionCandidates" c
   LEFT JOIN "HistoricalException" e ON e.kind=c.kind AND e."sourceId"=c."sourceId"
   LEFT JOIN LATERAL (SELECT * FROM "ExceptionReview" WHERE "exceptionId"=e.id ORDER BY sequence DESC LIMIT 1) r ON true
   JOIN "DeliveryBillingReadiness" b ON b."deliveryId"=c."deliveryId"`)
  ).rows;
  checks.push({
    name: "Every live historical contradiction is fail-closed or independently Owner resolved",
    pass: historicalControls.every((c) =>
      !c.invoiceReady
        ? c.authoritativeDelivered === null
        : c.status === "RESOLVED" &&
          ["CORRECT_KG", "APPROVE_LOSS"].includes(c.decision),
    ),
  });
  const reviewPermissions = (
    await runtime.query(
      `SELECT has_table_privilege(current_user,'"HistoricalProvenance"','INSERT') AS forge_origin,has_table_privilege(current_user,'"ExceptionReview"','UPDATE') AS edit_review,has_table_privilege(current_user,'"ExceptionReview"','DELETE') AS delete_review`,
    )
  ).rows[0];
  checks.push({
    name: "Runtime cannot forge provenance or mutate review history",
    pass: Object.values(reviewPermissions).every((v) => !v),
  });
  const review = (await admin.query('SELECT id FROM "ExceptionReview" LIMIT 1'))
    .rows[0];
  if (review) {
    await rejects(
      "Review history immutable even under admin probe",
      'UPDATE "ExceptionReview" SET reason=$1 WHERE id=$2',
      ["silent change", review.id],
    );
  }
  const captured = (
    await admin.query('SELECT id FROM "HistoricalException" LIMIT 1')
  ).rows[0];
  if (captured) {
    await rejects(
      "Source evidence immutable even under admin probe",
      'UPDATE "HistoricalException" SET origin=$1 WHERE id=$2',
      ["SYNTHETIC_DEVELOPMENT", captured.id],
    );
  }
  const unguarded = (
    await runtime.query(
      `SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='D'`,
    )
  ).rows;
  checks.push({
    name: "No integrity triggers left disabled after legacy fixture import",
    pass: unguarded.length === 0,
  });
  const result = {
    executedAt: new Date().toISOString(),
    role,
    permissions,
    checks,
    migrations,
    invalidBalances: balances,
    negativeAvailable: available,
    receiptCostMismatches: receiptCosts,
    productLotMismatches: mismatches,
    historicalReview: { kg: legacyKg, loss: legacyLoss },
    historicalControls,
    reviewPermissions,
    phase3Ready: checks.every((c) => c.pass),
  };
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(
    evidenceDir + "/database.json",
    JSON.stringify(result, null, 2),
  );
  console.log(
    JSON.stringify(
      {
        checks,
        phase3Ready: result.phase3Ready,
        historicalKg: legacyKg.length,
        historicalLosses: legacyLoss.length,
      },
      null,
      2,
    ),
  );
  if (checks.some((c) => !c.pass)) process.exitCode = 1;
} finally {
  await runtime.end();
  await admin.end();
}
