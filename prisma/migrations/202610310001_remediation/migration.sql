BEGIN;
-- Additive upgrade. Existing source quantities, rates and outcomes are retained.
ALTER TABLE "GoodsReceipt" ADD COLUMN "allocatedCost" numeric(28,2) NOT NULL DEFAULT 0;
ALTER TABLE "StockMovement" ADD COLUMN "costAmount" numeric(28,2) NOT NULL DEFAULT 0;
ALTER TABLE "Dispatch" ADD COLUMN "cancellationReason" text, ADD COLUMN "cancelledAt" timestamp(3), ADD COLUMN "cancelledBy" text REFERENCES "User"(id);

-- Derived receipt costs allocate the rounded cumulative purchase-line value.
ALTER TABLE "GoodsReceipt" DISABLE TRIGGER receipt_immutable;
WITH costs AS (
 SELECT r.id, round(sum(r.quantity) OVER w*i.rate,2)-round((sum(r.quantity) OVER w-r.quantity)*i.rate,2) AS cost
 FROM "GoodsReceipt" r JOIN "PurchaseItem" i ON i.id=r."purchaseItemId"
 WINDOW w AS (PARTITION BY r."purchaseItemId" ORDER BY r."createdAt",r.id ROWS UNBOUNDED PRECEDING)
) UPDATE "GoodsReceipt" r SET "allocatedCost"=c.cost FROM costs c WHERE c.id=r.id;
ALTER TABLE "GoodsReceipt" ENABLE TRIGGER receipt_immutable;

-- Replay costs only into new columns; never change original stock quantities.
CREATE TEMP TABLE replay_costs (LIKE "StockMovement") ON COMMIT DROP;
ALTER TABLE "StockMovement" DISABLE TRIGGER movement_immutable;
DO $$
DECLARE m record; qty numeric; cost numeric; amount numeric;
BEGIN
 FOR m IN SELECT * FROM "StockMovement" ORDER BY "createdAt",id LOOP
  IF m."from"='EXTERNAL' THEN
   SELECT COALESCE(r."allocatedCost",round(m.quantity*l."unitCost",2)) INTO amount
   FROM "StockLot" l LEFT JOIN "GoodsReceipt" r ON r.id=l."receiptId" WHERE l.id=m."lotId";
  ELSE
   SELECT COALESCE(sum(CASE WHEN x."to"=m."from" THEN x.quantity ELSE 0 END)-sum(CASE WHEN x."from"=m."from" THEN x.quantity ELSE 0 END),0),
          COALESCE(sum(CASE WHEN x."to"=m."from" THEN x."costAmount" ELSE 0 END)-sum(CASE WHEN x."from"=m."from" THEN x."costAmount" ELSE 0 END),0)
   INTO qty,cost FROM replay_costs x WHERE x."lotId"=m."lotId"
   AND (m."from"='WAREHOUSE' OR x."dispatchItemId"=m."dispatchItemId");
   IF qty<m.quantity OR qty=0 THEN RAISE EXCEPTION 'Historical stock replay cannot reconcile %',m.id; END IF;
   amount:=CASE WHEN qty=m.quantity THEN cost ELSE round(cost*m.quantity/qty,2) END;
  END IF;
  UPDATE "StockMovement" SET "costAmount"=amount WHERE id=m.id;
  INSERT INTO replay_costs SELECT * FROM "StockMovement" WHERE id=m.id;
 END LOOP;
END $$;
ALTER TABLE "StockMovement" ENABLE TRIGGER movement_immutable;
ALTER TABLE "GoodsReceipt" ADD CHECK ("allocatedCost">=0);
ALTER TABLE "StockMovement" ADD CHECK ("costAmount">=0);

CREATE FUNCTION guard_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE i record; prior numeric; u text;
BEGIN
 SELECT * INTO i FROM "PurchaseItem" WHERE id=NEW."purchaseItemId" FOR UPDATE;
 SELECT unit INTO u FROM "Product" WHERE id=i."productId";
 IF i."purchaseId"<>NEW."purchaseId" OR i.voided THEN RAISE EXCEPTION 'Receipt purchase mismatch'; END IF;
 IF u='PIECE' AND (NEW.quantity<>trunc(NEW.quantity) OR NEW."expectedQuantity"<>trunc(NEW."expectedQuantity")) THEN RAISE EXCEPTION 'Pieces require whole quantities'; END IF;
 IF u='KG' AND NEW."measuredWeightKg" IS NOT NULL AND NEW.quantity<>NEW."measuredWeightKg" THEN RAISE EXCEPTION 'Conflicting KG receipt weight'; END IF;
 SELECT COALESCE(sum(quantity),0) INTO prior FROM "GoodsReceipt" WHERE "purchaseItemId"=i.id;
 IF prior+NEW.quantity>i.quantity THEN RAISE EXCEPTION 'Receipt exceeds purchase'; END IF;
 NEW."allocatedCost":=round((prior+NEW.quantity)*i.rate,2)-round(prior*i.rate,2);
 RETURN NEW;
END $$;
CREATE TRIGGER receipt_integrity BEFORE INSERT ON "GoodsReceipt" FOR EACH ROW EXECUTE FUNCTION guard_receipt();

CREATE FUNCTION guard_lot() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE i record;
BEGIN
 IF NEW."receiptId" IS NOT NULL THEN
  SELECT p.* INTO i FROM "GoodsReceipt" r JOIN "PurchaseItem" p ON p.id=r."purchaseItemId" WHERE r.id=NEW."receiptId";
  IF i."productId"<>NEW."productId" OR i.rate<>NEW."unitCost" THEN RAISE EXCEPTION 'Lot product or cost differs from receipt'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER lot_receipt_guard BEFORE INSERT ON "StockLot" FOR EACH ROW EXECUTE FUNCTION guard_lot();
CREATE TRIGGER lot_immutable BEFORE UPDATE OR DELETE ON "StockLot" FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

CREATE FUNCTION guard_movement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE l record; qty numeric; cost numeric; p text; received numeric;
BEGIN
 SELECT * INTO l FROM "StockLot" WHERE id=NEW."lotId" FOR UPDATE;
 IF l."productId"<>NEW."productId" THEN RAISE EXCEPTION 'Stock lot product mismatch'; END IF;
 IF NEW."dispatchItemId" IS NOT NULL THEN
  SELECT i."productId" INTO p FROM "DispatchItem" d JOIN "SalesOrderItem" i ON i.id=d."orderItemId" WHERE d.id=NEW."dispatchItemId";
  IF p<>NEW."productId" THEN RAISE EXCEPTION 'Dispatch product mismatch'; END IF;
 END IF;
 IF NEW."from"='EXTERNAL' THEN
  IF EXISTS(SELECT 1 FROM "StockMovement" WHERE "lotId"=l.id AND "from"='EXTERNAL') THEN RAISE EXCEPTION 'Lot already received'; END IF;
  IF l."receiptId" IS NOT NULL THEN
   SELECT quantity,"allocatedCost" INTO received,cost FROM "GoodsReceipt" WHERE id=l."receiptId";
   IF NEW.quantity<>received OR NEW."sourceId"<>l."receiptId" THEN RAISE EXCEPTION 'Receipt movement mismatch'; END IF;
   NEW."costAmount":=cost;
  ELSE NEW."costAmount":=round(NEW.quantity*l."unitCost",2);
  END IF;
 ELSE
  SELECT COALESCE(sum(CASE WHEN m."to"=NEW."from" THEN m.quantity ELSE 0 END)-sum(CASE WHEN m."from"=NEW."from" THEN m.quantity ELSE 0 END),0),
         COALESCE(sum(CASE WHEN m."to"=NEW."from" THEN m."costAmount" ELSE 0 END)-sum(CASE WHEN m."from"=NEW."from" THEN m."costAmount" ELSE 0 END),0)
  INTO qty,cost FROM "StockMovement" m WHERE m."lotId"=l.id
  AND (NEW."from"='WAREHOUSE' OR m."dispatchItemId"=NEW."dispatchItemId");
  IF qty<NEW.quantity OR qty=0 THEN RAISE EXCEPTION 'Insufficient stock in source bucket'; END IF;
  NEW."costAmount":=CASE WHEN qty=NEW.quantity THEN cost ELSE round(cost*NEW.quantity/qty,2) END;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER movement_integrity BEFORE INSERT ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION guard_movement();

CREATE FUNCTION guard_load() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE u text;
BEGIN
 SELECT p.unit INTO u FROM "SalesOrderItem" i JOIN "Product" p ON p.id=i."productId" WHERE i.id=NEW."orderItemId";
 IF u='PIECE' AND NEW.quantity<>trunc(NEW.quantity) THEN RAISE EXCEPTION 'Pieces require whole load'; END IF;
 IF u='KG' AND NEW."measuredWeightKg" IS NOT NULL AND NEW.quantity<>NEW."measuredWeightKg" THEN RAISE EXCEPTION 'Conflicting KG load weight'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER load_integrity BEFORE INSERT OR UPDATE ON "DispatchItem" FOR EACH ROW EXECUTE FUNCTION guard_load();
CREATE FUNCTION guard_delivery_weight() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE u text;
BEGIN
 SELECT p.unit INTO u FROM "DispatchItem" d JOIN "SalesOrderItem" i ON i.id=d."orderItemId" JOIN "Product" p ON p.id=i."productId" WHERE d.id=NEW."dispatchItemId";
 IF u='KG' AND NEW."measuredWeightKg" IS NOT NULL AND NEW.delivered<>NEW."measuredWeightKg" THEN RAISE EXCEPTION 'Conflicting KG delivery weight'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER delivery_weight_guard BEFORE INSERT ON "DeliveryConfirmation" FOR EACH ROW EXECUTE FUNCTION guard_delivery_weight();
CREATE FUNCTION guard_resolution() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD."resolvedAt" IS NOT NULL THEN RAISE EXCEPTION 'Verified discrepancy is immutable'; END IF;
 IF NEW."resolvedAt" IS NOT NULL AND (NEW."resolvedBy" IS NULL OR NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."resolvedBy" AND role='OWNER' AND active)) THEN RAISE EXCEPTION 'Only active Owner may approve discrepancy'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER discrepancy_approval_guard BEFORE INSERT OR UPDATE ON "DeliveryDiscrepancy" FOR EACH ROW EXECUTE FUNCTION guard_resolution();
CREATE FUNCTION guard_trip() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status='COMPLETED' AND NEW.status<>OLD.status THEN RAISE EXCEPTION 'Completed trip is terminal'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER trip_terminal BEFORE UPDATE ON "Trip" FOR EACH ROW EXECUTE FUNCTION guard_trip();
CREATE FUNCTION guard_dispatch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t text;
BEGIN
 SELECT status INTO t FROM "Trip" WHERE id=NEW."tripId" FOR UPDATE;
 IF t='COMPLETED' AND NEW.status<>'CANCELLED' THEN RAISE EXCEPTION 'Completed trip cannot load again'; END IF;
 IF TG_OP='UPDATE' AND OLD.status<>'DRAFT' AND NEW.status<>OLD.status THEN RAISE EXCEPTION 'Dispatch status is terminal'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER dispatch_trip_guard BEFORE INSERT OR UPDATE ON "Dispatch" FOR EACH ROW EXECUTE FUNCTION guard_dispatch();
COMMIT;
