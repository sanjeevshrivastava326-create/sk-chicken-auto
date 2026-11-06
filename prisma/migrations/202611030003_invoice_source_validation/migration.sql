BEGIN;
CREATE OR REPLACE FUNCTION finance_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE i record; source_record record; t record;
BEGIN
 PERFORM finance_lock();
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Invoice lines cannot be deleted'; END IF;
 SELECT * INTO i FROM "Invoice" WHERE id=NEW."invoiceId";
 IF i.status<>'DRAFT' THEN RAISE EXCEPTION 'Posted invoice items immutable'; END IF;
 IF TG_OP='UPDATE' AND (to_jsonb(NEW)-'cost') IS DISTINCT FROM (to_jsonb(OLD)-'cost') THEN RAISE EXCEPTION 'Create a replacement draft to change lines'; END IF;
 SELECT o."customerId",p.id AS product,p.unit,s.rate,d."deliveredAt" INTO source_record FROM "DeliveryConfirmation" d JOIN "DispatchItem" x ON x.id=d."dispatchItemId" JOIN "SalesOrderItem" s ON s.id=x."orderItemId" JOIN "SalesOrder" o ON o.id=s."orderId" JOIN "Product" p ON p.id=s."productId" WHERE d.id=NEW."deliveryId";
 SELECT * INTO t FROM "TaxConfiguration" WHERE id=NEW."taxId";
 IF source_record."customerId"<>i."customerId" OR source_record.rate<>NEW.rate OR t."productId"<>source_record.product OR t.mode<>i.mode OR i.date<t."validFrom" OR i.date>t."validTo" OR (source_record.unit='PIECE' AND trunc(NEW.quantity)<>NEW.quantity) THEN RAISE EXCEPTION 'Invoice source, unit or tax rule mismatch'; END IF;
 IF i.date::date<(source_record."deliveredAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date THEN RAISE EXCEPTION 'Invoice cannot predate delivery'; END IF;
 IF NEW.net<>round(NEW.quantity*NEW.rate,2)-NEW.discount OR NEW.cgst<>round(NEW.net*t.cgst/100,2) OR NEW.sgst<>round(NEW.net*t.sgst/100,2) OR NEW.igst<>round(NEW.net*t.igst/100,2) OR NEW.cess<>round(NEW.net*t.cess/100,2) THEN RAISE EXCEPTION 'Invoice arithmetic mismatch'; END IF;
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
    IF EXISTS(SELECT 1 FROM "StockMovement" m JOIN "DeliveryConfirmation" d ON d."dispatchItemId"=m."dispatchItemId" LEFT JOIN "InventoryRecognition" r ON r."lotId"=m."lotId" WHERE d.id=l."deliveryId" AND m."to"='DELIVERED' AND (r.id IS NULL OR EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId"))) THEN RAISE EXCEPTION 'Recognise source inventory before billing'; END IF;
   END LOOP;
   fiscal:=to_char(NEW.date::date - interval '3 months','YY');
   INSERT INTO "InvoiceSequence" (id,value) VALUES('I/'||p.prefix||'/'||fiscal,1) ON CONFLICT(id) DO UPDATE SET value="InvoiceSequence".value+1 RETURNING value INTO prior;
   NEW.number:=p.prefix||'/'||fiscal||'/'||lpad(prior::text,6,'0'); NEW."postedAt":=CURRENT_TIMESTAMP;
  END IF;
 END IF;
 RETURN NEW;
END $$;
COMMIT;
