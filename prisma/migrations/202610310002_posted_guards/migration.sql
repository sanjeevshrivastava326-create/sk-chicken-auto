BEGIN;
CREATE FUNCTION guard_posted_lines() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='PurchaseItem' THEN
  IF EXISTS(SELECT 1 FROM "GoodsReceipt" WHERE "purchaseItemId"=OLD.id) THEN RAISE EXCEPTION 'Receipted purchase line is immutable'; END IF;
 ELSIF TG_TABLE_NAME='SalesOrderItem' THEN
  IF EXISTS(SELECT 1 FROM "DispatchItem" d JOIN "Dispatch" h ON h.id=d."dispatchId" WHERE d."orderItemId"=OLD.id AND h.status='CONFIRMED') THEN RAISE EXCEPTION 'Dispatched sales line is immutable'; END IF;
 ELSIF TG_TABLE_NAME='DispatchItem' THEN
  IF EXISTS(SELECT 1 FROM "Dispatch" WHERE id=OLD."dispatchId" AND status<>'DRAFT') THEN RAISE EXCEPTION 'Posted dispatch line is immutable'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER purchase_posted_guard BEFORE UPDATE OR DELETE ON "PurchaseItem" FOR EACH ROW EXECUTE FUNCTION guard_posted_lines();
CREATE TRIGGER sales_posted_guard BEFORE UPDATE OR DELETE ON "SalesOrderItem" FOR EACH ROW EXECUTE FUNCTION guard_posted_lines();
CREATE TRIGGER load_posted_guard BEFORE UPDATE OR DELETE ON "DispatchItem" FOR EACH ROW EXECUTE FUNCTION guard_posted_lines();
CREATE FUNCTION guard_reservation_product() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "SalesOrderItem" WHERE id=NEW."orderItemId" AND "productId"=NEW."productId") THEN RAISE EXCEPTION 'Reservation product mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER reservation_product_guard BEFORE INSERT OR UPDATE ON "StockReservation" FOR EACH ROW EXECUTE FUNCTION guard_reservation_product();
CREATE FUNCTION guard_loss_actor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."to"='WASTE' AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND role='OWNER' AND active) THEN RAISE EXCEPTION 'Only Owner can post verified loss'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER movement_loss_actor BEFORE INSERT ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION guard_loss_actor();
INSERT INTO "AuditLog" (id,action,"entityType","entityId","requestId","createdAt")
VALUES ('remediation-cost-policy-v1','MIGRATION_COST_ALLOCATION','Migration','202610310001_remediation','remediation-cost-policy-v1',CURRENT_TIMESTAMP);
COMMIT;
