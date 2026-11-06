BEGIN;
ALTER TABLE "Invoice" ADD COLUMN "postingEvidence" jsonb;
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
  IF OLD.status<>'DRAFT' OR NEW.status NOT IN ('POSTED','CANCELLED') OR (to_jsonb(OLD)-ARRAY['status','number','postedAt','journalId','postingEvidence']) IS DISTINCT FROM (to_jsonb(NEW)-ARRAY['status','number','postedAt','journalId','postingEvidence']) THEN RAISE EXCEPTION 'Only draft posting or cancellation allowed'; END IF;
  IF NEW.status='POSTED' THEN
   IF NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j.id=NEW."journalId" AND j.kind='INVOICE' AND j."sourceId"=NEW.id AND j.date=NEW.date) THEN RAISE EXCEPTION 'Invoice requires its own matching journal'; END IF;
   IF NOT EXISTS(SELECT 1 FROM "InvoiceItem" WHERE "invoiceId"=NEW.id) OR (SELECT sum(net+cgst+sgst+igst+cess) FROM "InvoiceItem" WHERE "invoiceId"=NEW.id)<=0 THEN RAISE EXCEPTION 'Invoice must contain positive billable value'; END IF;
   NEW."postingEvidence":='[]'::jsonb;
   FOR l IN SELECT * FROM "InvoiceItem" WHERE "invoiceId"=NEW.id LOOP
    SELECT * INTO g FROM "DeliveryBillingReadiness" WHERE "deliveryId"=l."deliveryId";
    IF NOT FOUND OR NOT g."invoiceReady" THEN RAISE EXCEPTION 'Delivery is not invoice-ready'; END IF;
    SELECT COALESCE(sum(quantity),0),COALESCE(sum(cost),0) INTO prior,priorcost FROM "ActiveInvoiceItems" WHERE "deliveryId"=l."deliveryId";
    IF prior+l.quantity>g."authoritativeDelivered" THEN RAISE EXCEPTION 'Delivery already billed or over-invoiced'; END IF;
    SELECT COALESCE(sum(CASE WHEN m."to"='DELIVERED' THEN m."costAmount" ELSE 0 END)-sum(CASE WHEN m."from"='DELIVERED' THEN m."costAmount" ELSE 0 END),0) INTO costs FROM "StockMovement" m JOIN "DeliveryConfirmation" d ON d."dispatchItemId"=m."dispatchItemId" WHERE d.id=l."deliveryId";
    IF l.cost<>round((prior+l.quantity)*costs/g."authoritativeDelivered",2)-priorcost THEN RAISE EXCEPTION 'Invoice cost allocation mismatch'; END IF;
    IF EXISTS(SELECT 1 FROM "StockMovement" m JOIN "DeliveryConfirmation" d ON d."dispatchItemId"=m."dispatchItemId" WHERE d.id=l."deliveryId" AND m."to"='DELIVERED' AND NOT EXISTS(SELECT 1 FROM "InventoryRecognition" r WHERE r."lotId"=m."lotId" AND NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId"))) THEN RAISE EXCEPTION 'Recognise source inventory before billing'; END IF;
    NEW."postingEvidence":=NEW."postingEvidence"||jsonb_build_array(jsonb_build_object('invoiceItemId',l.id,'deliveryId',l."deliveryId",'authoritativeDelivered',g."authoritativeDelivered",'ledgerCost',costs,'reviewIds',(SELECT COALESCE(jsonb_agg(r.id),'[]'::jsonb) FROM "HistoricalException" e JOIN "ExceptionReview" r ON r."exceptionId"=e.id WHERE e."deliveryId"=l."deliveryId" AND r.status='RESOLVED')));
   END LOOP;
   fiscal:=to_char(NEW.date::date - interval '3 months','YY');
   INSERT INTO "InvoiceSequence" (id,value) VALUES('I/'||p.prefix||'/'||fiscal,1) ON CONFLICT(id) DO UPDATE SET value="InvoiceSequence".value+1 RETURNING value INTO prior;
   NEW.number:=p.prefix||'/'||fiscal||'/'||lpad(prior::text,6,'0'); NEW."postedAt":=CURRENT_TIMESTAMP;
  END IF;
 END IF;
 RETURN NEW;
END $$;

GRANT UPDATE("postingEvidence") ON "Invoice" TO skchicken_runtime;
COMMIT;
