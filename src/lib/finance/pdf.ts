import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { obj, rows, str, type Row } from "@/components/trading/types";
const escape = (value: unknown) =>
  str(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export function invoiceHtml(invoice: Row) {
  const seller = obj(obj(invoice.snapshot).seller),
    customer = obj(obj(invoice.snapshot).customer);
  const title =
    invoice.mode === "UNREGISTERED"
      ? "NON-GST BILL"
      : invoice.mode === "EXEMPT"
        ? "BILL OF SUPPLY"
        : "TAX INVOICE";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escape(invoice.number || "Draft invoice")}</title><style>@page{size:A4;margin:18mm 12mm 20mm}body{font-family:Arial,sans-serif;color:#183d32;font-size:10px;line-height:1.5}h1{font-size:26px;margin:0}h2{font-size:17px}header{border-bottom:3px solid #195740;padding-bottom:12px}section{margin:14px 0;break-inside:avoid}.columns{display:flex;gap:25px}.columns>div{flex:1}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0}table{border-collapse:collapse;width:100%;font-size:9px;table-layout:fixed}th,td{text-align:right;padding:7px 3px;border-bottom:1px solid #d7e0db;overflow-wrap:anywhere}th:first-child,td:first-child{text-align:left;width:23%}thead{display:table-header-group;background:#eaf1ed}tr{break-inside:avoid}.status{font-weight:bold;font-size:14px}.total{text-align:right;font-size:15px}.muted{color:#576761}.signature{margin-top:35px}.small{font-size:9px}</style></head><body>
 <header><h1>${escape(seller.name)}</h1><p>${escape(seller.address)}</p><p>GSTIN: ${escape(seller.gstin || "Unregistered")} | State: ${escape(seller.stateCode)}</p></header>
 <section><h2>${title}</h2><p class="status">${escape(invoice.financialStatus)} ${invoice.status === "DRAFT" ? " - PREVIEW ONLY; NOT A POSTED DOCUMENT" : ""}</p><p>Number: ${escape(invoice.number || "Not assigned until posting")} | Date: ${escape(invoice.date)} | Due: ${escape(invoice.dueDate)}</p></section>
 <section class="columns"><div><strong>BILL TO</strong><p>${escape(customer.name)}</p><p>${escape(customer.address)}</p><p>GSTIN: ${escape(customer.gstin || "Not supplied")}</p></div><div><strong>PLACE OF SUPPLY</strong><p>State code ${escape(invoice.stateCode)}</p><p>Currency INR | Mode: ${escape(invoice.mode)}</p><p>Reference: ${escape(invoice.reason)}</p></div></section>
 <table><thead><tr><th>Product / HSN / unit</th><th>Qty</th><th>Rate</th><th>Discount</th><th>Taxable / net</th><th>CGST</th><th>SGST / UTGST</th><th>IGST</th><th>Cess</th></tr></thead><tbody>${rows(
   invoice.items,
 )
   .map((l) => {
     const s = obj(l.snapshot),
       p = obj(s.product),
       t = obj(s.tax);
     return `<tr><td>${escape(p.name)}<br>HSN ${escape(t.hsn || "n/a")} | ${escape(p.unit)}</td><td>${escape(l.quantity)}</td><td>${escape(l.rate)}</td><td>${escape(l.discount)}</td><td>${escape(l.net)}</td><td>${escape(l.cgst)}<br>${escape(t.cgst)}%</td><td>${escape(l.sgst)}<br>${escape(t.sgst)}% ${escape(t.stateTaxLabel)}</td><td>${escape(l.igst)}<br>${escape(t.igst)}%</td><td>${escape(l.cess)}<br>${escape(t.cess)}%</td></tr>`;
   })
   .join("")}</tbody></table>
 <section class="total"><p>Net INR ${escape(invoice.net)}</p><p>Tax INR ${escape(invoice.tax)}</p><p><strong>Total INR ${escape(invoice.total)}</strong></p><p>Credited INR ${escape(invoice.credited)}</p><p>Outstanding INR ${escape(invoice.outstanding)}</p></section>
 <section><strong>Delivery references</strong>${rows(invoice.items)
   .map(
     (l) =>
       `<p class="small">${escape(l.deliveryId)} | Order ${escape(obj(l.snapshot).order)} | ${escape(obj(l.snapshot).deliveryAddress)}</p>`,
   )
   .join("")}</section>
 <section class="signature"><p>Authorised signatory: ____________________</p><p class="muted small">${invoice.status === "DRAFT" ? "Draft preview has no invoice number or accounting effect." : "Posted source values are immutable; corrections require linked credit notes or reversals."}</p><p class="muted small">Document ID: ${escape(invoice.id)}. This document is not evidence of payment. Electronic reporting or statutory certification is not provided by this software.</p></section></body></html>`;
}
// Brand banner for every generated PDF (invoice, receipt, statement, report).
// Embedded as a data URI because the PDF browser context blocks all network access.
let logo: string | null | undefined;
function brandLogo() {
  if (logo === undefined)
    try {
      logo =
        "data:image/jpeg;base64," +
        readFileSync(
          join(process.cwd(), "public/brand/sk-chicken-logo.jpg"),
        ).toString("base64");
    } catch {
      logo = null;
    }
  return logo;
}
export function brandHtml(html: string) {
  const src = brandLogo();
  if (!src) return html;
  const banner = `<div class="sk-brand" style="display:flex;align-items:center;gap:10px;margin:0 0 10px;padding-bottom:8px;border-bottom:1px solid #d7e0db"><img src="${src}" alt="SK Chicken" style="height:44px;width:auto"><span style="font:bold 13px Arial,sans-serif;color:#195740;letter-spacing:.3px">SK Chicken</span></div>`;
  return html.replace(/<body[^>]*>/i, (m) => m + banner);
}
let active = 0;
export async function invoicePdf(invoice: Row) {
  return htmlPdf(invoiceHtml(invoice));
}
export async function htmlPdf(html: string) {
  if (active >= 2) throw Error("PDF capacity busy; retry");
  active++;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    browser = await chromium.launch({
      channel: process.env.PDF_BROWSER_CHANNEL || "chrome",
      headless: true,
      timeout: 20000,
    });
    deadline = setTimeout(() => {
      void browser?.close();
    }, 30000);
    const context = await browser.newContext({
      javaScriptEnabled: false,
      serviceWorkers: "block",
    });
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    await page.setContent(brandHtml(html), {
      waitUntil: "load",
      timeout: 10000,
    });
    return await page.pdf({
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<div></div>",
      footerTemplate:
        '<div style="font-size:8px;text-align:center;width:100%">SK Chicken | Page <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally {
    if (deadline) clearTimeout(deadline);
    if (browser) await browser.close();
    active--;
  }
}
