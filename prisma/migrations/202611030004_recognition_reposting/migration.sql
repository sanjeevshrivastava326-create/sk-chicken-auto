BEGIN;
ALTER TABLE "InventoryRecognition" DROP CONSTRAINT "InventoryRecognition_lotId_key";
CREATE INDEX "InventoryRecognition_lotId_idx" ON "InventoryRecognition"("lotId");
ALTER TABLE "JournalEntry" ADD CONSTRAINT journal_date_format CHECK(date~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_date_format CHECK(date~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND "dueDate"~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
CREATE OR REPLACE FUNCTION finance_source_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE j record; i record; s record; total numeric; used numeric; taxes record; credits record; n integer; prefix text; fy text;
BEGIN
 PERFORM finance_lock(); SELECT * INTO j FROM "JournalEntry" WHERE id=NEW."journalId";
 IF NOT FOUND OR j."sourceId"<>NEW.id THEN RAISE EXCEPTION 'Journal source mismatch'; END IF;
 IF TG_TABLE_NAME='InventoryRecognition' THEN
  IF EXISTS(SELECT 1 FROM "InventoryRecognition" r WHERE r."lotId"=NEW."lotId" AND NOT EXISTS(SELECT 1 FROM "JournalEntry" rev WHERE rev."reversalOf"=r."journalId")) THEN RAISE EXCEPTION 'Source inventory already recognised'; END IF;
  IF j.kind<>'PURCHASE' THEN RAISE EXCEPTION 'Purchase journal required'; END IF;
  SELECT l."receiptId",r."allocatedCost",p."supplierId" INTO s FROM "StockLot" l LEFT JOIN "GoodsReceipt" r ON r.id=l."receiptId" LEFT JOIN "PurchaseItem" x ON x.id=r."purchaseItemId" LEFT JOIN "Purchase" p ON p.id=x."purchaseId" WHERE l.id=NEW."lotId";
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown stock lot'; END IF;
  SELECT COALESCE(sum("costAmount"),0) INTO total FROM "StockMovement" WHERE "lotId"=NEW."lotId" AND "from"='EXTERNAL' AND "to"='WAREHOUSE';
  IF NEW.amount<>total OR NEW."supplierId" IS DISTINCT FROM s."supplierId" THEN RAISE EXCEPTION 'Inventory recognition amount or supplier mismatch'; END IF;
  IF s."receiptId" IS NULL AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=j."actorId" AND role='OWNER') THEN RAISE EXCEPTION 'Opening stock requires Owner'; END IF;
 ELSIF TG_TABLE_NAME='OpeningBalance' THEN
  IF j.kind<>'OPENING' OR NOT EXISTS(SELECT 1 FROM "User" WHERE id=j."actorId" AND role='OWNER') THEN RAISE EXCEPTION 'Opening balance requires Owner'; END IF;
 ELSE
  SELECT * INTO i FROM "Invoice" WHERE id=NEW."invoiceId";
  IF j.kind<>'CREDIT' OR i.status<>'POSTED' OR j.date<i.date OR EXISTS(SELECT 1 FROM "JournalEntry" WHERE "reversalOf"=i."journalId") THEN RAISE EXCEPTION 'Active posted invoice required for credit'; END IF;
  SELECT sum(net) AS net,sum(cgst) AS cgst,sum(sgst) AS sgst,sum(igst) AS igst,sum(cess) AS cess INTO taxes FROM "InvoiceItem" WHERE "invoiceId"=i.id;
  SELECT COALESCE(sum(c.net),0) AS net,COALESCE(sum(c.cgst),0) AS cgst,COALESCE(sum(c.sgst),0) AS sgst,COALESCE(sum(c.igst),0) AS igst,COALESCE(sum(c.cess),0) AS cess INTO credits FROM "CreditNote" c WHERE c."invoiceId"=i.id AND NOT EXISTS(SELECT 1 FROM "JournalEntry" WHERE "reversalOf"=c."journalId");
  IF credits.net+NEW.net>taxes.net OR NEW.cgst<>round((credits.net+NEW.net)*taxes.cgst/taxes.net,2)-credits.cgst OR NEW.sgst<>round((credits.net+NEW.net)*taxes.sgst/taxes.net,2)-credits.sgst OR NEW.igst<>round((credits.net+NEW.net)*taxes.igst/taxes.net,2)-credits.igst OR NEW.cess<>round((credits.net+NEW.net)*taxes.cess/taxes.net,2)-credits.cess THEN RAISE EXCEPTION 'Credit exceeds invoice or tax allocation mismatch'; END IF;
  SELECT p.prefix INTO prefix FROM "BillingProfile" p WHERE id=i."profileId"; fy:=to_char(j.date::date-interval '3 months','YY');
  INSERT INTO "InvoiceSequence"(id,value) VALUES('C/'||prefix||'/'||fy,1) ON CONFLICT(id) DO UPDATE SET value="InvoiceSequence".value+1 RETURNING value INTO n;
  NEW.number:='C'||prefix||'/'||fy||'/'||lpad(n::text,6,'0');
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION finance_invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record; l record; g record; prior numeric; costs numeric; priorcost numeric; fiscal text;
BEGIN
 PERFORM finance_lock();
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Invoices cannot be deleted'; END IF;
 IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND active AND role IN ('OWNER','ACCOUNTANT')) THEN RAISE EXCEPTION 'Finance role required'; END IF;
 SELECT * INTO p FROM "BillingProfile" WHERE id=NEW."profileId";
 IF (NEW.mode='UNREGISTERED')=p.registered OR (NEW.mode='GST_INTRA' AND NEW."stateCode"<>p."stateCode") OR (NEW.mode='GST_INTER' AND NEW."stateCode"=p."stateCode") THEN RAISE EXCEPTION 'Billing registration or place of supply mismatch'; END IF;
 IF NEW.date::date>(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date THEN RAISE EXCEPTION 'Future posting dates forbidden'; END IF;
 IF TG_OP='INSERT' AND NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'Create a draft first'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.status<>'DRAFT' OR NEW.status NOT IN ('POSTED','CANCELLED') OR (to_jsonb(OLD)-ARRAY['status','number','postedAt','journalId']) IS DISTINCT FROM (to_jsonb(NEW)-ARRAY['status','number','postedAt','journalId']) THEN RAISE EXCEPTION 'Only draft posting or cancellation allowed'; END IF;
  IF NEW.status='POSTED' THEN
   IF NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j.id=NEW."journalId" AND j.kind='INVOICE' AND j."sourceId"=NEW.id AND j.date=NEW.date) THEN RAISE EXCEPTION 'Invoice requires its own matching journal'; END IF;
   IF NOT EXISTS(SELECT 1 FROM "InvoiceItem" WHERE "invoiceId"=NEW.id) OR (SELECT sum(net+cgst+sgst+igst+cess) FROM "InvoiceItem" WHERE "invoiceId"=NEW.id)<=0 THEN RAISE EXCEPTION 'Invoice must contain positive billable value'; END IF;
   FOR l IN SELECT * FROM "InvoiceItem" WHERE "invoiceId"=NEW.id LOOP
    SELECT * INTO g FROM "DeliveryBillingReadiness" WHERE "deliveryId"=l."deliveryId";
    IF NOT FOUND OR NOT g."invoiceReady" THEN RAISE EXCEPTION 'Delivery is not invoice-ready'; END IF;
    SELECT COALESCE(sum(quantity),0),COALESCE(sum(cost),0) INTO prior,priorcost FROM "ActiveInvoiceItems" WHERE "deliveryId"=l."deliveryId";
    IF prior+l.quantity>g."authoritativeDelivered" THEN RAISE EXCEPTION 'Delivery already billed or over-invoiced'; END IF;
    SELECT COALESCE(sum(CASE WHEN m."to"='DELIVERED' THEN m."costAmount" ELSE 0 END)-sum(CASE WHEN m."from"='DELIVERED' THEN m."costAmount" ELSE 0 END),0) INTO costs FROM "StockMovement" m JOIN "DeliveryConfirmation" d ON d."dispatchItemId"=m."dispatchItemId" WHERE d.id=l."deliveryId";
    IF l.cost<>round((prior+l.quantity)*costs/g."authoritativeDelivered",2)-priorcost THEN RAISE EXCEPTION 'Invoice cost allocation mismatch'; END IF;
    IF EXISTS(SELECT 1 FROM "StockMovement" m JOIN "DeliveryConfirmation" d ON d."dispatchItemId"=m."dispatchItemId" WHERE d.id=l."deliveryId" AND m."to"='DELIVERED' AND NOT EXISTS(SELECT 1 FROM "InventoryRecognition" r WHERE r."lotId"=m."lotId" AND NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId"))) THEN RAISE EXCEPTION 'Recognise source inventory before billing'; END IF;
   END LOOP;
   fiscal:=to_char(NEW.date::date - interval '3 months','YY');
   INSERT INTO "InvoiceSequence" (id,value) VALUES('I/'||p.prefix||'/'||fiscal,1) ON CONFLICT(id) DO UPDATE SET value="InvoiceSequence".value+1 RETURNING value INTO prior;
   NEW.number:=p.prefix||'/'||fiscal||'/'||lpad(prior::text,6,'0'); NEW."postedAt":=CURRENT_TIMESTAMP;
  END IF;
 END IF;
 RETURN NEW;
END $$;
COMMIT;
