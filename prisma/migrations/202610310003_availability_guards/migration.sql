BEGIN;
CREATE FUNCTION guard_available_stock() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE physical numeric; reserved numeric; own numeric:=0;
BEGIN
 -- The product lock serialises direct SQL writes as well as service commands.
 PERFORM id FROM "Product" WHERE id=NEW."productId" FOR UPDATE;
 SELECT COALESCE(sum(CASE WHEN "to"='WAREHOUSE' THEN quantity ELSE 0 END)-sum(CASE WHEN "from"='WAREHOUSE' THEN quantity ELSE 0 END),0) INTO physical FROM "StockMovement" WHERE "productId"=NEW."productId";
 SELECT COALESCE(sum(quantity),0) INTO reserved FROM "StockReservation" WHERE "productId"=NEW."productId";
 IF TG_TABLE_NAME='StockReservation' THEN
  IF TG_OP='UPDATE' AND OLD."productId"=NEW."productId" THEN own:=OLD.quantity; END IF;
  IF NEW.quantity>physical-reserved+own THEN RAISE EXCEPTION 'Reservation exceeds available warehouse stock'; END IF;
 ELSIF NEW."from"='WAREHOUSE' AND NEW.quantity>physical-reserved THEN
  RAISE EXCEPTION 'Movement would consume reserved stock';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER available_movement_guard BEFORE INSERT ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION guard_available_stock();
CREATE TRIGGER available_reservation_guard BEFORE INSERT OR UPDATE ON "StockReservation" FOR EACH ROW EXECUTE FUNCTION guard_available_stock();
COMMIT;
