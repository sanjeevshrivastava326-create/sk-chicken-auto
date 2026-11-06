BEGIN;
ALTER TABLE "FinancialOperation" ADD COLUMN command jsonb NOT NULL DEFAULT '{}';
ALTER TABLE "BillingProfile" ADD CONSTRAINT registration_identity CHECK(registered=(gstin IS NOT NULL));
CREATE OR REPLACE FUNCTION finance_source_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE j record; i record; s record; total numeric; used numeric; taxes record; credits record; n integer; prefix text; fy text;
BEGIN
 PERFORM finance_lock(); SELECT * INTO j FROM "JournalEntry" WHERE id=NEW."journalId";
 IF NOT FOUND OR j."sourceId"<>NEW.id THEN RAISE EXCEPTION 'Journal source mismatch'; END IF;
 IF TG_TABLE_NAME='InventoryRecognition' THEN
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
CREATE OR REPLACE FUNCTION finance_validate_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE jid text; total numeric; rowcount integer;
BEGIN
 jid:=CASE WHEN TG_TABLE_NAME='JournalEntry' THEN to_jsonb(NEW)->>'id' WHEN TG_TABLE_NAME='JournalLine' THEN to_jsonb(NEW)->>'entryId' ELSE to_jsonb(NEW)->>'journalId' END;
 SELECT count(*) INTO rowcount FROM finance_expected_lines(jid); IF rowcount=0 THEN RAISE EXCEPTION 'Journal requires a linked posted source'; END IF;
 SELECT COALESCE(sum(debit-credit),0) INTO total FROM "JournalLine" WHERE "entryId"=jid; IF total<>0 THEN RAISE EXCEPTION 'Journal is not balanced'; END IF;
 IF EXISTS(WITH expected AS (SELECT code,COALESCE(customer,'') c,COALESCE(supplier,'') s,sum(amount) amount FROM finance_expected_lines(jid) GROUP BY 1,2,3), actual AS (SELECT "accountCode" code,COALESCE("customerId",'') c,COALESCE("supplierId",'') s,sum(debit-credit) amount FROM "JournalLine" WHERE "entryId"=jid GROUP BY 1,2,3) SELECT 1 FROM expected e FULL JOIN actual a USING(code,c,s) WHERE COALESCE(e.amount,0)<>COALESCE(a.amount,0)) THEN RAISE EXCEPTION 'Journal does not match its authoritative source'; END IF;
 RETURN NULL;
END $$;
COMMIT;
