-- AddForeignKey
ALTER TABLE "RateHistory" ADD CONSTRAINT "RateHistory_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryDiscrepancy" ADD CONSTRAINT "DeliveryDiscrepancy_resolvedBy_fkey" FOREIGN KEY ("resolvedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION validate_product_quantity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE unit_value "ProductUnit";
BEGIN
 SELECT unit INTO unit_value FROM "Product" WHERE id=NEW."productId";
 IF unit_value='PIECE' AND NEW.quantity<>trunc(NEW.quantity) THEN RAISE EXCEPTION 'Pieces require whole quantities'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER order_unit_guard BEFORE INSERT OR UPDATE ON "SalesOrderItem" FOR EACH ROW EXECUTE FUNCTION validate_product_quantity();
CREATE TRIGGER purchase_unit_guard BEFORE INSERT OR UPDATE ON "PurchaseItem" FOR EACH ROW EXECUTE FUNCTION validate_product_quantity();
CREATE TRIGGER movement_unit_guard BEFORE INSERT ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION validate_product_quantity();
CREATE TRIGGER reservation_unit_guard BEFORE INSERT OR UPDATE ON "StockReservation" FOR EACH ROW EXECUTE FUNCTION validate_product_quantity();
CREATE FUNCTION validate_delivery_total() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE loaded numeric; unit_value "ProductUnit";
BEGIN
 SELECT d.quantity,p.unit INTO loaded,unit_value FROM "DispatchItem" d JOIN "SalesOrderItem" i ON i.id=d."orderItemId" JOIN "Product" p ON p.id=i."productId" WHERE d.id=NEW."dispatchItemId";
 IF NEW.delivered+NEW.returned+NEW.lost+NEW.unresolved<>loaded THEN RAISE EXCEPTION 'Delivery outcomes must equal load'; END IF;
 IF unit_value='PIECE' AND (NEW.delivered<>trunc(NEW.delivered) OR NEW.returned<>trunc(NEW.returned) OR NEW.lost<>trunc(NEW.lost) OR NEW.unresolved<>trunc(NEW.unresolved)) THEN RAISE EXCEPTION 'Pieces require whole delivery quantities'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER delivery_total_guard BEFORE INSERT ON "DeliveryConfirmation" FOR EACH ROW EXECUTE FUNCTION validate_delivery_total();
CREATE FUNCTION prevent_product_unit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.unit<>OLD.unit THEN RAISE EXCEPTION 'Product unit is immutable'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER product_unit_guard BEFORE UPDATE ON "Product" FOR EACH ROW EXECUTE FUNCTION prevent_product_unit_change();
