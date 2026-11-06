BEGIN;
CREATE TABLE "BillingProfile" (id text PRIMARY KEY,name text NOT NULL,address text NOT NULL,"stateCode" text NOT NULL CHECK("stateCode"~'^[0-9]{2}$'),gstin text,registered boolean NOT NULL,prefix text NOT NULL CHECK(prefix~'^[A-Z]{1,3}$'),evidence text NOT NULL CHECK(length(trim(evidence))>=5),"actorId" text NOT NULL REFERENCES "User"(id),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CHECK((registered AND gstin~'^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' AND left(gstin,2)="stateCode") OR (NOT registered AND gstin IS NULL)));
CREATE TABLE "TaxConfiguration" (id text PRIMARY KEY,"productId" text NOT NULL REFERENCES "Product"(id),mode text NOT NULL CHECK(mode IN ('GST_INTRA','GST_INTER','EXEMPT','UNREGISTERED')),hsn text NOT NULL,cgst numeric(7,3) NOT NULL,sgst numeric(7,3) NOT NULL,igst numeric(7,3) NOT NULL,cess numeric(7,3) NOT NULL,"stateTaxLabel" text NOT NULL CHECK("stateTaxLabel" IN ('SGST','UTGST')),"validFrom" text NOT NULL,"validTo" text NOT NULL,evidence text NOT NULL CHECK(length(trim(evidence))>=5),"actorId" text NOT NULL REFERENCES "User"(id),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CHECK(cgst>=0 AND sgst>=0 AND igst>=0 AND cess>=0 AND cgst+sgst+igst+cess<=100),CHECK((mode='GST_INTRA' AND cgst=sgst AND igst=0) OR (mode='GST_INTER' AND cgst=0 AND sgst=0) OR (mode IN ('EXEMPT','UNREGISTERED') AND cgst+sgst+igst+cess=0)),CHECK("validFrom"::date<="validTo"::date),CHECK(mode='UNREGISTERED' OR hsn~'^[0-9]{4,8}$'));
CREATE INDEX "TaxConfiguration_productId_validFrom_idx" ON "TaxConfiguration"("productId","validFrom");
CREATE TABLE "InvoiceSequence" (id text PRIMARY KEY,value integer NOT NULL DEFAULT 0 CHECK(value>=0 AND value<=999999));
CREATE TABLE "LedgerAccount" (code text PRIMARY KEY,name text NOT NULL,type text NOT NULL CHECK(type IN ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')));
INSERT INTO "LedgerAccount" VALUES ('AR','Customer receivables','ASSET'),('AP','Supplier payables','LIABILITY'),('INVENTORY','Recognised inventory','ASSET'),('SALES','Invoiced sales','INCOME'),('CGST','Output CGST','LIABILITY'),('SGST','Output SGST or UTGST','LIABILITY'),('IGST','Output IGST','LIABILITY'),('CESS','Output cess','LIABILITY'),('COGS','Cost of goods invoiced','EXPENSE'),('OPENING','Opening balance equity','EQUITY');
CREATE TABLE "JournalEntry" (id text PRIMARY KEY,kind text NOT NULL CHECK(kind IN ('INVOICE','CREDIT','PURCHASE','OPENING','REVERSAL')),"sourceId" text NOT NULL,date text NOT NULL,"actorId" text NOT NULL REFERENCES "User"(id),reason text NOT NULL CHECK(length(trim(reason))>0),evidence text NOT NULL CHECK(length(trim(evidence))>=5),"reversalOf" text UNIQUE REFERENCES "JournalEntry"(id),"requestId" text NOT NULL UNIQUE,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(kind,"sourceId"),CHECK((kind='REVERSAL')=("reversalOf" IS NOT NULL)));
CREATE INDEX "JournalEntry_date_idx" ON "JournalEntry"(date);
CREATE TABLE "JournalLine" (id text PRIMARY KEY,"entryId" text NOT NULL REFERENCES "JournalEntry"(id),"accountCode" text NOT NULL REFERENCES "LedgerAccount"(code),"customerId" text REFERENCES "Customer"(id),"supplierId" text REFERENCES "Supplier"(id),debit numeric(18,2) NOT NULL,credit numeric(18,2) NOT NULL,CHECK((debit>0 AND credit=0) OR (credit>0 AND debit=0)),CHECK(("accountCode"='AR')=("customerId" IS NOT NULL)),CHECK(("accountCode"='AP')=("supplierId" IS NOT NULL)));
CREATE INDEX "JournalLine_customerId_accountCode_idx" ON "JournalLine"("customerId","accountCode");
CREATE INDEX "JournalLine_supplierId_accountCode_idx" ON "JournalLine"("supplierId","accountCode");
CREATE TABLE "Invoice" (id text PRIMARY KEY,"customerId" text NOT NULL REFERENCES "Customer"(id),"profileId" text NOT NULL REFERENCES "BillingProfile"(id),date text NOT NULL,"dueDate" text NOT NULL,"stateCode" text NOT NULL CHECK("stateCode"~'^[0-9]{2}$'),mode text NOT NULL CHECK(mode IN ('GST_INTRA','GST_INTER','EXEMPT','UNREGISTERED')),status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','POSTED','CANCELLED')),number text UNIQUE,snapshot jsonb NOT NULL,reason text NOT NULL,"actorId" text NOT NULL REFERENCES "User"(id),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"postedAt" timestamp(3),"journalId" text UNIQUE REFERENCES "JournalEntry"(id),CHECK("dueDate"::date>=date::date),CHECK((status='POSTED' AND number IS NOT NULL AND "journalId" IS NOT NULL AND "postedAt" IS NOT NULL) OR (status<>'POSTED' AND number IS NULL AND "journalId" IS NULL AND "postedAt" IS NULL)));
CREATE INDEX "Invoice_customerId_date_idx" ON "Invoice"("customerId",date);
CREATE TABLE "InvoiceItem" (id text PRIMARY KEY,"invoiceId" text NOT NULL REFERENCES "Invoice"(id),"deliveryId" text NOT NULL REFERENCES "DeliveryConfirmation"(id),"taxId" text NOT NULL REFERENCES "TaxConfiguration"(id),quantity numeric(18,3) NOT NULL CHECK(quantity>0),rate numeric(18,2) NOT NULL CHECK(rate>=0),discount numeric(18,2) NOT NULL CHECK(discount>=0),net numeric(18,2) NOT NULL CHECK(net>=0),cgst numeric(18,2) NOT NULL CHECK(cgst>=0),sgst numeric(18,2) NOT NULL CHECK(sgst>=0),igst numeric(18,2) NOT NULL CHECK(igst>=0),cess numeric(18,2) NOT NULL CHECK(cess>=0),cost numeric(18,2) NOT NULL DEFAULT 0 CHECK(cost>=0),snapshot jsonb NOT NULL,UNIQUE("invoiceId","deliveryId"));
CREATE INDEX "InvoiceItem_deliveryId_idx" ON "InvoiceItem"("deliveryId");
CREATE TABLE "InventoryRecognition" (id text PRIMARY KEY,"lotId" text NOT NULL UNIQUE REFERENCES "StockLot"(id),"supplierId" text REFERENCES "Supplier"(id),amount numeric(18,2) NOT NULL CHECK(amount>=0),"journalId" text NOT NULL UNIQUE REFERENCES "JournalEntry"(id));
CREATE TABLE "OpeningBalance" (id text PRIMARY KEY,"customerId" text REFERENCES "Customer"(id),"supplierId" text REFERENCES "Supplier"(id),reference text NOT NULL UNIQUE,amount numeric(18,2) NOT NULL CHECK(amount>0),side text NOT NULL CHECK(side IN ('DEBIT','CREDIT')),"journalId" text NOT NULL UNIQUE REFERENCES "JournalEntry"(id),CHECK(("customerId" IS NOT NULL)<>("supplierId" IS NOT NULL)));
CREATE TABLE "CreditNote" (id text PRIMARY KEY,"invoiceId" text NOT NULL REFERENCES "Invoice"(id),number text NOT NULL UNIQUE,net numeric(18,2) NOT NULL CHECK(net>0),cgst numeric(18,2) NOT NULL CHECK(cgst>=0),sgst numeric(18,2) NOT NULL CHECK(sgst>=0),igst numeric(18,2) NOT NULL CHECK(igst>=0),cess numeric(18,2) NOT NULL CHECK(cess>=0),"journalId" text NOT NULL UNIQUE REFERENCES "JournalEntry"(id));
CREATE INDEX "CreditNote_invoiceId_idx" ON "CreditNote"("invoiceId");
CREATE TABLE "FinancialOperation" ("requestId" text PRIMARY KEY,"actorId" text NOT NULL REFERENCES "User"(id),hash text NOT NULL,result jsonb NOT NULL,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE FUNCTION finance_lock() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM id FROM "TradingLock" WHERE id='trading' FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Trading lock missing'; END IF; END $$;
CREATE FUNCTION finance_owner_config() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND active AND role='OWNER') THEN RAISE EXCEPTION 'Only active Owner may configure billing'; END IF; RETURN NEW; END $$;
CREATE TRIGGER billing_owner BEFORE INSERT ON "BillingProfile" FOR EACH ROW EXECUTE FUNCTION finance_owner_config();
CREATE TRIGGER tax_owner BEFORE INSERT ON "TaxConfiguration" FOR EACH ROW EXECUTE FUNCTION finance_owner_config();
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['BillingProfile','TaxConfiguration','LedgerAccount','JournalEntry','JournalLine','InventoryRecognition','OpeningBalance','CreditNote','FinancialOperation'] LOOP EXECUTE format('CREATE TRIGGER finance_immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation()',t); END LOOP; END $$;
CREATE VIEW "ActiveInvoiceItems" AS SELECT l.*,i."customerId",i.date FROM "InvoiceItem" l JOIN "Invoice" i ON i.id=l."invoiceId" WHERE i.status='POSTED' AND NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=i."journalId");
CREATE FUNCTION finance_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE i record; d record; t record;
BEGIN
 PERFORM finance_lock();
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Invoice lines cannot be deleted'; END IF;
 SELECT * INTO i FROM "Invoice" WHERE id=NEW."invoiceId";
 IF i.status<>'DRAFT' THEN RAISE EXCEPTION 'Posted invoice items immutable'; END IF;
 IF TG_OP='UPDATE' AND (to_jsonb(NEW)-'cost') IS DISTINCT FROM (to_jsonb(OLD)-'cost') THEN RAISE EXCEPTION 'Create a replacement draft to change lines'; END IF;
 SELECT o."customerId",p.id AS product,p.unit,s.rate,d."deliveredAt" INTO d FROM "DeliveryConfirmation" d JOIN "DispatchItem" x ON x.id=d."dispatchItemId" JOIN "SalesOrderItem" s ON s.id=x."orderItemId" JOIN "SalesOrder" o ON o.id=s."orderId" JOIN "Product" p ON p.id=s."productId" WHERE d.id=NEW."deliveryId";
 SELECT * INTO t FROM "TaxConfiguration" WHERE id=NEW."taxId";
 IF d."customerId"<>i."customerId" OR d.rate<>NEW.rate OR t."productId"<>d.product OR t.mode<>i.mode OR i.date<t."validFrom" OR i.date>t."validTo" OR (d.unit='PIECE' AND trunc(NEW.quantity)<>NEW.quantity) THEN RAISE EXCEPTION 'Invoice source, unit or tax rule mismatch'; END IF;
 IF i.date::date<(d."deliveredAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date THEN RAISE EXCEPTION 'Invoice cannot predate delivery'; END IF;
 IF NEW.net<>round(NEW.quantity*NEW.rate,2)-NEW.discount OR NEW.cgst<>round(NEW.net*t.cgst/100,2) OR NEW.sgst<>round(NEW.net*t.sgst/100,2) OR NEW.igst<>round(NEW.net*t.igst/100,2) OR NEW.cess<>round(NEW.net*t.cess/100,2) THEN RAISE EXCEPTION 'Invoice arithmetic mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER invoice_item_guard BEFORE INSERT OR UPDATE OR DELETE ON "InvoiceItem" FOR EACH ROW EXECUTE FUNCTION finance_item_guard();
CREATE FUNCTION finance_invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE TRIGGER invoice_guard BEFORE INSERT OR UPDATE OR DELETE ON "Invoice" FOR EACH ROW EXECUTE FUNCTION finance_invoice_guard();
CREATE FUNCTION finance_source_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE j record; i record; s record; total numeric; used numeric; taxes record; credits record; n integer; prefix text; fy text;
BEGIN
 PERFORM finance_lock(); SELECT * INTO j FROM "JournalEntry" WHERE id=NEW."journalId";
 IF NOT FOUND OR j."sourceId"<>NEW.id THEN RAISE EXCEPTION 'Journal source mismatch'; END IF;
 IF TG_TABLE_NAME='InventoryRecognition' THEN
  IF j.kind<>'PURCHASE' THEN RAISE EXCEPTION 'Purchase journal required'; END IF;
  SELECT l."goodsReceiptId",r."allocatedCost",p."supplierId" INTO s FROM "StockLot" l LEFT JOIN "GoodsReceipt" r ON r.id=l."goodsReceiptId" LEFT JOIN "PurchaseItem" x ON x.id=r."purchaseItemId" LEFT JOIN "Purchase" p ON p.id=x."purchaseId" WHERE l.id=NEW."lotId";
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown stock lot'; END IF;
  SELECT COALESCE(sum("costAmount"),0) INTO total FROM "StockMovement" WHERE "lotId"=NEW."lotId" AND "from"='EXTERNAL' AND "to"='WAREHOUSE';
  IF NEW.amount<>total OR NEW."supplierId" IS DISTINCT FROM s."supplierId" THEN RAISE EXCEPTION 'Inventory recognition amount or supplier mismatch'; END IF;
  IF s."goodsReceiptId" IS NULL AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=j."actorId" AND role='OWNER') THEN RAISE EXCEPTION 'Opening stock requires Owner'; END IF;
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
CREATE TRIGGER recognition_guard BEFORE INSERT ON "InventoryRecognition" FOR EACH ROW EXECUTE FUNCTION finance_source_guard();
CREATE TRIGGER opening_guard BEFORE INSERT ON "OpeningBalance" FOR EACH ROW EXECUTE FUNCTION finance_source_guard();
CREATE TRIGGER credit_guard BEFORE INSERT ON "CreditNote" FOR EACH ROW EXECUTE FUNCTION finance_source_guard();
CREATE FUNCTION finance_journal_actor() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original record;
BEGIN
 PERFORM finance_lock();
 IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND active AND role IN ('OWNER','ACCOUNTANT')) THEN RAISE EXCEPTION 'Finance role required'; END IF;
 IF NEW.date::date>(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date THEN RAISE EXCEPTION 'Future journal date forbidden'; END IF;
 IF NEW.kind='REVERSAL' THEN
  IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND role='OWNER') THEN RAISE EXCEPTION 'Only Owner may reverse'; END IF;
  SELECT * INTO original FROM "JournalEntry" WHERE id=NEW."reversalOf";
  IF NOT FOUND OR original.kind='REVERSAL' OR NEW."sourceId"<>original.id OR NEW.date<original.date THEN RAISE EXCEPTION 'Invalid reversal'; END IF;
  IF original.kind='INVOICE' AND EXISTS(SELECT 1 FROM "CreditNote" c WHERE c."invoiceId"=original."sourceId" AND NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=c."journalId")) THEN RAISE EXCEPTION 'Reverse active credit notes first'; END IF;
  IF original.kind='PURCHASE' AND EXISTS(SELECT 1 FROM "InventoryRecognition" r JOIN "StockMovement" m ON m."lotId"=r."lotId" JOIN "DeliveryConfirmation" d ON d."dispatchItemId"=m."dispatchItemId" JOIN "ActiveInvoiceItems" a ON a."deliveryId"=d.id WHERE r.id=original."sourceId") THEN RAISE EXCEPTION 'Reverse dependent invoices before inventory recognition'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER journal_actor BEFORE INSERT ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION finance_journal_actor();
CREATE FUNCTION finance_expected_lines(jid text) RETURNS TABLE(code text,customer text,supplier text,amount numeric) LANGUAGE sql AS $$
WITH j AS (SELECT * FROM "JournalEntry" WHERE id=jid), inv AS (SELECT i."customerId",sum(l.net) net,sum(l.cgst) cgst,sum(l.sgst) sgst,sum(l.igst) igst,sum(l.cess) cess,sum(l.cost) cost FROM j JOIN "Invoice" i ON i.id=j."sourceId" AND i."journalId"=j.id JOIN "InvoiceItem" l ON l."invoiceId"=i.id WHERE j.kind='INVOICE' AND i.status='POSTED' GROUP BY i."customerId"), cr AS (SELECT c.*,i."customerId" FROM j JOIN "CreditNote" c ON c.id=j."sourceId" AND c."journalId"=j.id JOIN "Invoice" i ON i.id=c."invoiceId" WHERE j.kind='CREDIT'), rec AS (SELECT r.* FROM j JOIN "InventoryRecognition" r ON r.id=j."sourceId" AND r."journalId"=j.id WHERE j.kind='PURCHASE'), op AS (SELECT o.*,CASE WHEN o.side='DEBIT' THEN o.amount ELSE -o.amount END signed FROM j JOIN "OpeningBalance" o ON o.id=j."sourceId" AND o."journalId"=j.id WHERE j.kind='OPENING')
SELECT 'AR',"customerId",NULL,net+cgst+sgst+igst+cess FROM inv
UNION ALL SELECT v.code,NULL,NULL,v.amount FROM inv CROSS JOIN LATERAL (VALUES('SALES',-net),('CGST',-cgst),('SGST',-sgst),('IGST',-igst),('CESS',-cess),('COGS',cost),('INVENTORY',-cost)) v(code,amount)
UNION ALL SELECT 'AR',"customerId",NULL,-(net+cgst+sgst+igst+cess) FROM cr
UNION ALL SELECT v.code,NULL,NULL,v.amount FROM cr CROSS JOIN LATERAL (VALUES('SALES',net),('CGST',cgst),('SGST',sgst),('IGST',igst),('CESS',cess)) v(code,amount)
UNION ALL SELECT 'INVENTORY',NULL,NULL,amount FROM rec
UNION ALL SELECT CASE WHEN "supplierId" IS NULL THEN 'OPENING' ELSE 'AP' END,NULL,"supplierId",-amount FROM rec
UNION ALL SELECT CASE WHEN "customerId" IS NOT NULL THEN 'AR' ELSE 'AP' END,"customerId","supplierId",signed FROM op
UNION ALL SELECT 'OPENING',NULL,NULL,-signed FROM op
UNION ALL SELECT l."accountCode",l."customerId",l."supplierId",l.credit-l.debit FROM j JOIN "JournalLine" l ON l."entryId"=j."reversalOf" WHERE j.kind='REVERSAL';
$$;
CREATE FUNCTION finance_validate_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE jid text; total numeric; rowcount integer;
BEGIN
 jid:=CASE WHEN TG_TABLE_NAME='JournalEntry' THEN NEW.id WHEN TG_TABLE_NAME='JournalLine' THEN NEW."entryId" ELSE NEW."journalId" END;
 SELECT count(*) INTO rowcount FROM finance_expected_lines(jid); IF rowcount=0 THEN RAISE EXCEPTION 'Journal requires a linked posted source'; END IF;
 SELECT COALESCE(sum(debit-credit),0) INTO total FROM "JournalLine" WHERE "entryId"=jid; IF total<>0 THEN RAISE EXCEPTION 'Journal is not balanced'; END IF;
 IF EXISTS(WITH expected AS (SELECT code,COALESCE(customer,'') c,COALESCE(supplier,'') s,sum(amount) amount FROM finance_expected_lines(jid) GROUP BY 1,2,3), actual AS (SELECT "accountCode" code,COALESCE("customerId",'') c,COALESCE("supplierId",'') s,sum(debit-credit) amount FROM "JournalLine" WHERE "entryId"=jid GROUP BY 1,2,3) SELECT 1 FROM expected e FULL JOIN actual a USING(code,c,s) WHERE COALESCE(e.amount,0)<>COALESCE(a.amount,0)) THEN RAISE EXCEPTION 'Journal does not match its authoritative source'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER balanced_header AFTER INSERT ON "JournalEntry" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_validate_journal();
CREATE CONSTRAINT TRIGGER balanced_lines AFTER INSERT ON "JournalLine" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_validate_journal();
CREATE CONSTRAINT TRIGGER balanced_invoice AFTER UPDATE ON "Invoice" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN(NEW.status='POSTED') EXECUTE FUNCTION finance_validate_journal();
CREATE CONSTRAINT TRIGGER balanced_credit AFTER INSERT ON "CreditNote" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_validate_journal();
CREATE CONSTRAINT TRIGGER balanced_opening AFTER INSERT ON "OpeningBalance" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_validate_journal();
CREATE CONSTRAINT TRIGGER balanced_recognition AFTER INSERT ON "InventoryRecognition" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_validate_journal();
CREATE FUNCTION finance_protect_billed_stock() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE qty numeric; cost numeric; billed numeric; billedcost numeric;
BEGIN
 IF NEW."dispatchItemId" IS NULL THEN RETURN NULL; END IF;
 SELECT COALESCE(sum(CASE WHEN "to"='DELIVERED' THEN quantity ELSE 0 END)-sum(CASE WHEN "from"='DELIVERED' THEN quantity ELSE 0 END),0),COALESCE(sum(CASE WHEN "to"='DELIVERED' THEN "costAmount" ELSE 0 END)-sum(CASE WHEN "from"='DELIVERED' THEN "costAmount" ELSE 0 END),0) INTO qty,cost FROM "StockMovement" WHERE "dispatchItemId"=NEW."dispatchItemId";
 SELECT COALESCE(sum(a.quantity),0),COALESCE(sum(a.cost),0) INTO billed,billedcost FROM "ActiveInvoiceItems" a JOIN "DeliveryConfirmation" d ON d.id=a."deliveryId" WHERE d."dispatchItemId"=NEW."dispatchItemId";
 IF billed>qty OR billedcost>cost THEN RAISE EXCEPTION 'Reverse affected invoices before reducing billed stock or cost'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER protect_billed_stock AFTER INSERT ON "StockMovement" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_protect_billed_stock();
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='skchicken_runtime') THEN
 GRANT SELECT,INSERT ON "BillingProfile","TaxConfiguration","Invoice","InvoiceItem","JournalEntry","JournalLine","InventoryRecognition","OpeningBalance","CreditNote","FinancialOperation","InvoiceSequence" TO skchicken_runtime;
 GRANT SELECT ON "LedgerAccount","ActiveInvoiceItems" TO skchicken_runtime;
 GRANT UPDATE(value) ON "InvoiceSequence" TO skchicken_runtime;
 GRANT UPDATE(status,number,"postedAt","journalId") ON "Invoice" TO skchicken_runtime;
 GRANT UPDATE(cost) ON "InvoiceItem" TO skchicken_runtime;
 END IF; END $$;
COMMIT;
