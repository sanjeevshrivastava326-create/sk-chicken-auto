BEGIN;
CREATE TABLE "HistoricalProvenance" (
 "deliveryId" text PRIMARY KEY REFERENCES "DeliveryConfirmation"(id) ON DELETE RESTRICT,
 origin text NOT NULL CHECK(origin IN ('AUTOMATED_TEST','SYNTHETIC_DEVELOPMENT','SEED','REAL_BUSINESS','UNKNOWN')),
 evidence text NOT NULL CHECK(length(trim(evidence))>=5), "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "HistoricalException" (
 id text PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('KG_CONFLICT','UNAUTHORISED_LOSS')), "sourceId" text NOT NULL,
 "deliveryId" text NOT NULL REFERENCES "DeliveryConfirmation"(id) ON DELETE RESTRICT,
 "discrepancyId" text REFERENCES "DeliveryDiscrepancy"(id) ON DELETE RESTRICT,
 origin text NOT NULL, "sourceSnapshot" jsonb NOT NULL, "detectedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(kind,"sourceId")
);
CREATE INDEX "HistoricalException_deliveryId_idx" ON "HistoricalException"("deliveryId");
CREATE TABLE "ExceptionReview" (
 id text PRIMARY KEY, "exceptionId" text NOT NULL REFERENCES "HistoricalException"(id) ON DELETE RESTRICT,
 sequence integer NOT NULL CHECK(sequence>0), status text NOT NULL CHECK(status IN ('UNDER_REVIEW','RESOLVED','REJECTED')),
 decision text NOT NULL CHECK(decision IN ('START','CORRECT_KG','APPROVE_LOSS','REJECT','QUARANTINE_FIXTURE')),
 "beforeQuantity" numeric(18,3) NOT NULL CHECK("beforeQuantity">=0), "correctedQuantity" numeric(18,3) CHECK("correctedQuantity">=0),
 "originalValues" jsonb NOT NULL, reason text NOT NULL CHECK(length(trim(reason))>0), evidence text NOT NULL CHECK(length(trim(evidence))>=5),
 "reviewerId" text NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT, "requestId" text NOT NULL UNIQUE,
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE("exceptionId",sequence)
);
ALTER TABLE "StockMovement" ADD COLUMN "reviewId" text REFERENCES "ExceptionReview"(id) ON DELETE RESTRICT;
CREATE TRIGGER provenance_immutable BEFORE UPDATE OR DELETE ON "HistoricalProvenance" FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER exception_immutable BEFORE UPDATE OR DELETE ON "HistoricalException" FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER review_immutable BEFORE UPDATE OR DELETE ON "ExceptionReview" FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
-- Exact, independently retained audit evidence only. Never classify by name prefix.
INSERT INTO "HistoricalProvenance" ("deliveryId",origin,evidence)
SELECT d.id,'AUTOMATED_TEST','Confirmed failing AUD-03 fixture: docs/evidence/audit/observed-records.json at checkpoint 02f3ed8'
FROM "DeliveryConfirmation" d JOIN "DispatchItem" l ON l.id=d."dispatchItemId" JOIN "SalesOrderItem" i ON i.id=l."orderItemId" JOIN "Product" p ON p.id=i."productId"
WHERE d.id='cmvuw88as003dqk7gm4woazyz' AND p.code='AUD-P-97765c47' AND d.delivered=10 AND d."measuredWeightKg"=9;
INSERT INTO "HistoricalProvenance" ("deliveryId",origin,evidence)
SELECT d.id,'AUTOMATED_TEST','Confirmed failing AUD-01 fixture: docs/evidence/audit/observed-records.json at checkpoint 02f3ed8'
FROM "DeliveryDiscrepancy" x JOIN "DeliveryConfirmation" d ON d.id=x."deliveryId" JOIN "User" u ON u.id=x."resolvedBy"
WHERE x.id='cmvuw882z000zqk7gjocx2i14' AND x.quantity=10 AND u.role='DRIVER';

CREATE VIEW "HistoricalExceptionCandidates" AS
 SELECT 'KG_CONFLICT'::text AS kind,d.id AS "sourceId",d.id AS "deliveryId",NULL::text AS "discrepancyId",COALESCE(pr.origin,'UNKNOWN') AS origin,
 jsonb_build_object('delivery',to_jsonb(d),'product',jsonb_build_object('id',p.id,'code',p.code,'unit',p.unit),'provenance',to_jsonb(pr)) AS "sourceSnapshot"
 FROM "DeliveryConfirmation" d JOIN "DispatchItem" l ON l.id=d."dispatchItemId" JOIN "SalesOrderItem" i ON i.id=l."orderItemId" JOIN "Product" p ON p.id=i."productId" LEFT JOIN "HistoricalProvenance" pr ON pr."deliveryId"=d.id
 WHERE p.unit='KG' AND d."measuredWeightKg" IS NOT NULL AND d.delivered<>d."measuredWeightKg"
 UNION ALL
 SELECT 'UNAUTHORISED_LOSS',x.id,d.id,x.id,COALESCE(pr.origin,'UNKNOWN'),
 jsonb_build_object('delivery',to_jsonb(d),'discrepancy',to_jsonb(x),'originalResolverRole',u.role,'provenance',to_jsonb(pr))
 FROM "DeliveryDiscrepancy" x JOIN "DeliveryConfirmation" d ON d.id=x."deliveryId" LEFT JOIN "User" u ON u.id=x."resolvedBy" LEFT JOIN "HistoricalProvenance" pr ON pr."deliveryId"=d.id
 WHERE x.kind='LOST' AND x."resolvedAt" IS NOT NULL AND (x."resolvedBy" IS NULL OR u.role<>'OWNER');
CREATE FUNCTION capture_historical_exception() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c record;
BEGIN
 SELECT * INTO c FROM "HistoricalExceptionCandidates" WHERE kind=NEW.kind AND "sourceId"=NEW."sourceId";
 IF NOT FOUND THEN RAISE EXCEPTION 'No matching integrity failure'; END IF;
 NEW.id:='hx_'||md5(c.kind||':'||c."sourceId"); NEW."deliveryId":=c."deliveryId"; NEW."discrepancyId":=c."discrepancyId";
 NEW.origin:=c.origin; NEW."sourceSnapshot":=c."sourceSnapshot"; NEW."detectedAt":=CURRENT_TIMESTAMP;
 RETURN NEW;
END $$;
CREATE TRIGGER exception_capture BEFORE INSERT ON "HistoricalException" FOR EACH ROW EXECUTE FUNCTION capture_historical_exception();
CREATE FUNCTION register_historical_exceptions() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
 INSERT INTO "HistoricalException" (id,kind,"sourceId","deliveryId","discrepancyId",origin,"sourceSnapshot")
 SELECT 'hx_'||md5(kind||':'||"sourceId"),kind,"sourceId","deliveryId","discrepancyId",origin,"sourceSnapshot" FROM "HistoricalExceptionCandidates"
 ON CONFLICT(kind,"sourceId") DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END $$;
SELECT register_historical_exceptions();

CREATE FUNCTION validate_exception_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e record; prior record; d record; qty numeric;
BEGIN
 SELECT * INTO e FROM "HistoricalException" WHERE id=NEW."exceptionId" FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Exception not found'; END IF;
 IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."reviewerId" AND active AND role='OWNER') THEN RAISE EXCEPTION 'Only active Owner may review'; END IF;
 SELECT * INTO prior FROM "ExceptionReview" WHERE "exceptionId"=e.id ORDER BY sequence DESC LIMIT 1;
 IF NEW.sequence<>COALESCE(prior.sequence,0)+1 THEN RAISE EXCEPTION 'Review version conflict'; END IF;
 IF NEW.decision='START' THEN
  IF prior.id IS NOT NULL OR NEW.status<>'UNDER_REVIEW' THEN RAISE EXCEPTION 'Review already started'; END IF;
 ELSE
  IF prior.status IS DISTINCT FROM 'UNDER_REVIEW' THEN RAISE EXCEPTION 'Start review before deciding; terminal decisions cannot change'; END IF;
  IF NEW.status<>(CASE WHEN NEW.decision='REJECT' THEN 'REJECTED' ELSE 'RESOLVED' END) THEN RAISE EXCEPTION 'Invalid decision state'; END IF;
 END IF;
 SELECT * INTO d FROM "DeliveryConfirmation" WHERE id=e."deliveryId";
 SELECT COALESCE(sum(CASE WHEN "to"='DELIVERED' THEN quantity ELSE 0 END)-sum(CASE WHEN "from"='DELIVERED' THEN quantity ELSE 0 END),0) INTO qty FROM "StockMovement" WHERE "dispatchItemId"=d."dispatchItemId";
 NEW."beforeQuantity":=CASE WHEN e.kind='KG_CONFLICT' THEN qty ELSE (SELECT quantity FROM "DeliveryDiscrepancy" WHERE id=e."discrepancyId") END;
 IF NEW.decision='CORRECT_KG' THEN
  IF e.kind<>'KG_CONFLICT' OR NEW."correctedQuantity" IS NULL OR NEW."correctedQuantity">qty THEN RAISE EXCEPTION 'KG correction must be supported and cannot increase delivered stock'; END IF;
 ELSIF NEW."correctedQuantity" IS NOT NULL THEN RAISE EXCEPTION 'Quantity is only allowed for KG correction'; END IF;
 IF NEW.decision='APPROVE_LOSS' AND e.kind<>'UNAUTHORISED_LOSS' THEN RAISE EXCEPTION 'Not a historical loss'; END IF;
 IF NEW.decision='QUARANTINE_FIXTURE' AND e.origin NOT IN ('AUTOMATED_TEST','SYNTHETIC_DEVELOPMENT','SEED') THEN RAISE EXCEPTION 'Unknown or real records cannot be classified as fixtures'; END IF;
 IF e.kind='UNAUTHORISED_LOSS' AND NEW.decision IN ('APPROVE_LOSS','REJECT') THEN
  SELECT COALESCE(sum(CASE WHEN "to"='WASTE' THEN quantity ELSE 0 END)-sum(CASE WHEN "from"='WASTE' THEN quantity ELSE 0 END),0) INTO qty FROM "StockMovement" WHERE "dispatchItemId"=d."dispatchItemId";
  IF qty<NEW."beforeQuantity" THEN RAISE EXCEPTION 'Historical loss does not reconcile to waste custody'; END IF;
 END IF;
 NEW."originalValues":=jsonb_build_object('source',e."sourceSnapshot",'effectiveQuantityBefore',NEW."beforeQuantity",'correctedDelivered',NEW."correctedQuantity",'correctedMeasuredKg',NEW."correctedQuantity");
 NEW."createdAt":=CURRENT_TIMESTAMP; RETURN NEW;
END $$;
CREATE TRIGGER review_validate BEFORE INSERT ON "ExceptionReview" FOR EACH ROW EXECUTE FUNCTION validate_exception_review();

CREATE FUNCTION guard_historical_movement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r record; e record; d record; max_qty numeric; used numeric;
BEGIN
 IF NEW."reviewId" IS NULL THEN
  IF NEW."from" IN ('DELIVERED','WASTE') THEN RAISE EXCEPTION 'Historical reclassification requires an approved review'; END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO r FROM "ExceptionReview" WHERE id=NEW."reviewId";
 SELECT * INTO e FROM "HistoricalException" WHERE id=r."exceptionId";
 SELECT * INTO d FROM "DeliveryConfirmation" WHERE id=e."deliveryId";
 IF r.id IS NULL OR NEW."actorId"<>r."reviewerId" OR NEW."sourceId"<>r.id OR NEW."dispatchItemId" IS DISTINCT FROM d."dispatchItemId" OR NEW.kind<>'HISTORICAL_CORRECTION' OR NEW."postingKey"<>r."requestId"||':'||NEW."lotId" THEN RAISE EXCEPTION 'Correction source linkage invalid'; END IF;
 IF r.decision='CORRECT_KG' AND r.status='RESOLVED' THEN
  IF NEW."from"<>'DELIVERED' OR NEW."to"<>'RETURN_PENDING' THEN RAISE EXCEPTION 'KG correction must preserve return custody'; END IF;
  max_qty:=r."beforeQuantity"-r."correctedQuantity";
 ELSIF r.decision='REJECT' AND r.status='REJECTED' AND e.kind='UNAUTHORISED_LOSS' THEN
  IF NEW."from"<>'WASTE' OR NEW."to"<>'TRANSIT' THEN RAISE EXCEPTION 'Rejected loss returns to unresolved custody'; END IF;
  max_qty:=r."beforeQuantity";
 ELSE RAISE EXCEPTION 'Decision does not authorise inventory correction'; END IF;
 SELECT COALESCE(sum(quantity),0) INTO used FROM "StockMovement" WHERE "reviewId"=r.id;
 IF used+NEW.quantity>max_qty THEN RAISE EXCEPTION 'Duplicate or excessive correction movement'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER historical_movement_guard BEFORE INSERT ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION guard_historical_movement();
CREATE FUNCTION apply_exception_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e record; d record; item record; lot record; amount numeric; left_qty numeric; src "StockBucket"; dst "StockBucket"; available numeric;
BEGIN
 SELECT * INTO e FROM "HistoricalException" WHERE id=NEW."exceptionId";
 SELECT * INTO d FROM "DeliveryConfirmation" WHERE id=e."deliveryId";
 SELECT i.* INTO item FROM "DispatchItem" l JOIN "SalesOrderItem" i ON i.id=l."orderItemId" WHERE l.id=d."dispatchItemId";
 IF NEW.decision='CORRECT_KG' THEN left_qty:=NEW."beforeQuantity"-NEW."correctedQuantity"; src:='DELIVERED'; dst:='RETURN_PENDING';
 ELSIF NEW.decision='REJECT' AND e.kind='UNAUTHORISED_LOSS' THEN left_qty:=NEW."beforeQuantity"; src:='WASTE'; dst:='TRANSIT';
 ELSE RETURN NEW; END IF;
 IF left_qty=0 THEN RETURN NEW; END IF;
 amount:=left_qty;
 FOR lot IN SELECT * FROM "StockLot" WHERE "productId"=item."productId" ORDER BY "createdAt",id LOOP
  SELECT COALESCE(sum(CASE WHEN "to"=src THEN quantity ELSE 0 END)-sum(CASE WHEN "from"=src THEN quantity ELSE 0 END),0) INTO available FROM "StockMovement" WHERE "lotId"=lot.id AND "dispatchItemId"=d."dispatchItemId";
  IF available<=0 THEN CONTINUE; END IF;
  INSERT INTO "StockMovement" (id,"productId","lotId","from","to",quantity,kind,"sourceId","dispatchItemId",reason,"actorId","postingKey","reviewId")
  VALUES(gen_random_uuid()::text,item."productId",lot.id,src,dst,least(left_qty,available),'HISTORICAL_CORRECTION',NEW.id,d."dispatchItemId",NEW.reason,NEW."reviewerId",NEW."requestId"||':'||lot.id,NEW.id);
  left_qty:=left_qty-least(left_qty,available);
  EXIT WHEN left_qty=0;
 END LOOP;
 IF left_qty<>0 THEN RAISE EXCEPTION 'Correction cannot reconcile to original custody'; END IF;
 INSERT INTO "DeliveryDiscrepancy" (id,"deliveryId",kind,quantity,reason)
 VALUES(gen_random_uuid()::text,d.id,CASE WHEN dst='RETURN_PENDING' THEN 'RETURNED' ELSE 'UNRESOLVED' END,amount,'Historical review '||NEW.id||': '||NEW.reason);
 RETURN NEW;
END $$;
CREATE TRIGGER review_apply AFTER INSERT ON "ExceptionReview" FOR EACH ROW EXECUTE FUNCTION apply_exception_review();

-- The gate checks live defects as well as registered exceptions: skipping a scan cannot bypass it.
CREATE VIEW "DeliveryBillingReadiness" AS
WITH issues AS (
 SELECT kind,"sourceId","deliveryId" FROM "HistoricalExceptionCandidates"
 UNION SELECT kind,"sourceId","deliveryId" FROM "HistoricalException"
), gates AS (
 SELECT i."deliveryId",bool_or(r.status IS DISTINCT FROM 'RESOLVED' OR r.decision NOT IN ('CORRECT_KG','APPROVE_LOSS')) AS blocked,
 bool_or(r.decision='QUARANTINE_FIXTURE') AS quarantined,
 max(r."correctedQuantity") FILTER(WHERE r.decision='CORRECT_KG' AND r.status='RESOLVED') AS corrected,
 count(*)::integer AS "exceptionCount"
 FROM issues i LEFT JOIN "HistoricalException" e ON e.kind=i.kind AND e."sourceId"=i."sourceId"
 LEFT JOIN LATERAL (SELECT * FROM "ExceptionReview" WHERE "exceptionId"=e.id ORDER BY sequence DESC LIMIT 1) r ON true GROUP BY i."deliveryId"
), quantities AS (
 SELECT "dispatchItemId",COALESCE(sum(CASE WHEN "to"='DELIVERED' THEN quantity ELSE 0 END)-sum(CASE WHEN "from"='DELIVERED' THEN quantity ELSE 0 END),0) AS delivered FROM "StockMovement" GROUP BY 1
), state AS (
 SELECT d.id AS "deliveryId",d.delivered AS "recordedDelivered",COALESCE(q.delivered,0) AS "ledgerDelivered",
 COALESCE(g."exceptionCount",0) AS "exceptionCount",COALESCE(g.quarantined,false) AS quarantined,
 (NOT COALESCE(g.blocked,false) AND COALESCE(q.delivered,0)>0 AND COALESCE(q.delivered,0)=COALESCE(g.corrected,d.delivered)
 AND NOT EXISTS(SELECT 1 FROM "DeliveryDiscrepancy" x WHERE x."deliveryId"=d.id AND x.kind IN ('UNRESOLVED','LOST') AND x."resolvedAt" IS NULL)) AS "invoiceReady"
 FROM "DeliveryConfirmation" d LEFT JOIN gates g ON g."deliveryId"=d.id LEFT JOIN quantities q ON q."dispatchItemId"=d."dispatchItemId"
)
SELECT *,CASE WHEN "invoiceReady" THEN "ledgerDelivered" ELSE NULL END AS "authoritativeDelivered" FROM state;

INSERT INTO "AuditLog"(id,action,"entityType","entityId","requestId","createdAt") VALUES('historical-review-v1','HISTORICAL_EXCEPTIONS_FLAGGED','Migration','202610310004_historical_review','historical-review-v1',CURRENT_TIMESTAMP);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='skchicken_runtime') THEN
  GRANT SELECT ON "HistoricalProvenance","HistoricalExceptionCandidates","DeliveryBillingReadiness" TO skchicken_runtime;
  GRANT SELECT,INSERT ON "HistoricalException","ExceptionReview" TO skchicken_runtime;
  GRANT UPDATE(id) ON "HistoricalException" TO skchicken_runtime;
 END IF;
END $$;
COMMIT;
