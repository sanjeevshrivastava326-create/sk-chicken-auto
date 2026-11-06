"use client";
import { useState } from "react";
import {
  CommandForm,
  LinesEditor,
  DataTable,
  JsonHistory,
  type Field,
} from "./common";
import { type Row, type Catalog, str, rows, obj, label } from "./types";
const text = (
  name: string,
  label: string,
  value: unknown = "",
  required = true,
): Field => ({ name, label, value: str(value), required });
const choices = (data: Row[]) =>
  data.map((p) => ({
    value: p.id,
    label: label(p) + (p.unit ? " [" + str(p.unit) + "]" : ""),
  }));
export function Masters({
  resource,
  data,
  catalog,
  role,
  reload,
}: {
  resource: string;
  data: unknown;
  catalog: Catalog;
  role: string;
  reload: () => void;
}) {
  const [editing, setEditing] = useState<Row | null>(null),
    [create, setCreate] = useState(false);
  const owner = role === "OWNER";
  const customer = resource === "customers",
    supplier = resource === "suppliers";
  const canEdit = owner || (customer && role === "SALES");
  const row = editing ?? { id: "" };
  const common = [
    text("code", "Code", row.code),
    text("name", "Name", row.name),
  ];
  let fields: Field[];
  if (customer)
    fields = [
      ...common,
      text("contact", "Contact person", row.contact),
      text("mobile", "Mobile number", row.mobile),
      text("whatsapp", "WhatsApp number", row.whatsapp, false),
      text("billingAddress", "Billing address", row.billingAddress),
      text("gstin", "GSTIN (optional)", row.gstin, false),
      {
        ...text("creditLimit", "Credit limit (INR)", row.creditLimit ?? "0"),
        disabled: !owner,
      },
      {
        name: "paymentTermsDays",
        label: "Payment terms (days)",
        type: "number",
        value: Number(row.paymentTermsDays ?? 0),
        disabled: !owner,
      },
      {
        name: "active",
        label: "Active customer",
        type: "checkbox",
        value: Boolean(row.active ?? true),
        disabled: !owner,
      },
    ];
  else if (supplier)
    fields = [
      ...common,
      text("contact", "Contact person", row.contact),
      text("mobile", "Mobile number", row.mobile),
      text("address", "Address", row.address),
      text("gstin", "GSTIN (optional)", row.gstin, false),
      {
        name: "paymentTermsDays",
        label: "Payment terms (days)",
        type: "number",
        value: Number(row.paymentTermsDays ?? 0),
      },
      {
        name: "active",
        label: "Active supplier",
        type: "checkbox",
        value: Boolean(row.active ?? true),
      },
    ];
  else
    fields = [
      ...common,
      text("description", "Description", row.description, false),
      text("category", "Category (optional)", row.category, false),
      {
        name: "unit",
        label: "Unit (immutable after creation)",
        type: "select",
        value: str(row.unit) || "PIECE",
        options: [
          { value: "PIECE", label: "Pieces" },
          { value: "KG", label: "Kilograms" },
        ],
        required: true,
      },
      text(
        "sellingRate",
        "Default selling rate (INR / unit)",
        row.sellingRate ?? "0",
      ),
      text(
        "purchaseRate",
        "Default purchase rate (INR / unit)",
        row.purchaseRate ?? "0",
      ),
      {
        name: "active",
        label: "Active product",
        type: "checkbox",
        value: Boolean(row.active ?? true),
      },
      text("reason", "Reason for product / rate change", "Master maintenance"),
    ];
  return (
    <>
      <div className="section-title">
        <h2>{resource.charAt(0).toUpperCase() + resource.slice(1)}</h2>
        {canEdit && (
          <button
            className="primary"
            onClick={() => {
              setEditing(null);
              setCreate(true);
            }}
          >
            + New {customer ? "customer" : supplier ? "supplier" : "product"}
          </button>
        )}
      </div>
      <DataTable
        data={rows(data)}
        columns={[
          { key: "code", label: "Code" },
          { key: "name", label: "Name" },
          {
            key: customer ? "mobile" : supplier ? "mobile" : "unit",
            label: customer || supplier ? "Mobile" : "Unit",
          },
          {
            key: "active",
            label: "Status",
            render: (r) => (r.active ? "Active" : "Inactive"),
          },
        ]}
        onSelect={(r) => {
          setEditing(r);
          setCreate(false);
        }}
      />
      {editing && (
        <section className="panel record-detail">
          <h2>{label(editing)}</h2>
          <p>
            Record ID: {editing.id} | Version: {str(editing.version)}
          </p>
          {customer && (
            <>
              <p>
                Contact: {str(editing.contact)} | {str(editing.mobile)} |
                WhatsApp: {str(editing.whatsapp) || "Not recorded"}
              </p>
              <p>
                Billing: {str(editing.billingAddress)} | GSTIN:{" "}
                {str(editing.gstin) || "Not recorded"}
              </p>
              <p>
                Terms: {str(editing.paymentTermsDays)} days | Credit limit: INR{" "}
                {str(editing.creditLimit)}
              </p>
              <h3>Delivery addresses</h3>
              {rows(editing.addresses).map((a) => (
                <p key={a.id}>
                  {str(a.label)}: {str(a.address)}
                </p>
              ))}
              <h3>Customer rates</h3>
              {rows(editing.rates).map((r) => (
                <p key={r.id}>
                  {label(obj(r.product))}: INR {str(r.rate)} |{" "}
                  {str(r.validFrom)} to {str(r.validTo) || "open"} |{" "}
                  {r.active ? "Active" : "Superseded"}
                </p>
              ))}
              <h3>Recent order history</h3>
              {rows(editing.orders).map((o) => (
                <p key={o.id}>
                  <a href={"/orders?id=" + o.id}>{str(o.reference)}</a> |{" "}
                  {str(o.status)} | {str(o.deliveryDate)}
                </p>
              ))}
            </>
          )}
          {supplier && (
            <>
              <p>
                {str(editing.contact)} | {str(editing.mobile)} |{" "}
                {str(editing.address)}
              </p>
              <p>
                GSTIN: {str(editing.gstin) || "Not recorded"} | Terms:{" "}
                {str(editing.paymentTermsDays)} days
              </p>
              <h3>Products supplied</h3>
              {rows(editing.products).map((p) => (
                <p key={p.id}>
                  {label(obj(p.product))}: INR {str(p.purchaseRate)}
                </p>
              ))}
              <h3>Recent purchase history</h3>
              {rows(editing.purchases).map((p) => (
                <p key={p.id}>
                  <a href={"/purchases?id=" + p.id}>{str(p.reference)}</a> |
                  Supplier ref: {str(p.supplierReference)} | {str(p.status)}
                </p>
              ))}
            </>
          )}
          {!customer && !supplier && (
            <>
              <p>
                {str(editing.description)} | Category: {str(editing.category)} |
                Unit: {str(editing.unit)}
              </p>
              <p>
                Selling rate: INR {str(editing.sellingRate)}{" "}
                {owner || role === "ACCOUNTANT"
                  ? " | Purchase rate: INR " + str(editing.purchaseRate)
                  : ""}
              </p>
              <a href={"/rates?id=" + editing.id}>View rate revision history</a>
            </>
          )}
          {canEdit && (
            <button onClick={() => setCreate(true)}>
              Edit details / status
            </button>
          )}
        </section>
      )}
      {create && canEdit && (
        <section className="panel record-detail">
          <h2>
            {editing ? "Edit" : "New"}{" "}
            {customer ? "customer" : supplier ? "supplier" : "product"}
          </h2>
          <CommandForm
            key={row.id || "new"}
            type={
              customer
                ? "saveCustomer"
                : supplier
                  ? "saveSupplier"
                  : "saveProduct"
            }
            base={row.id ? { id: row.id, version: row.version } : {}}
            fields={fields}
            onSaved={() => {
              setCreate(false);
              setEditing(null);
              reload();
            }}
            confirmation={
              editing
                ? "Save this revision? Deactivation is blocked if open transactions or stock remain."
                : undefined
            }
          >
            {customer && (
              <LinesEditor
                name="addresses"
                kind="addresses"
                initial={rows(row.addresses)}
              />
            )}
            {supplier && (
              <LinesEditor
                name="products"
                kind="supplier"
                options={choices(catalog.products)}
                initial={rows(row.products)}
              />
            )}
          </CommandForm>
          <button onClick={() => setCreate(false)}>Close form</button>
        </section>
      )}
    </>
  );
}
export function Rates({
  data,
  catalog,
  role,
  reload,
}: {
  data: unknown;
  catalog: Catalog;
  role: string;
  reload: () => void;
}) {
  const value = obj(data);
  return (
    <>
      <h2>Customer rates and validity</h2>
      <DataTable
        data={rows(value.rates)}
        columns={[
          {
            key: "customer",
            label: "Customer",
            render: (r) => label(obj(r.customer)),
          },
          {
            key: "product",
            label: "Product",
            render: (r) => label(obj(r.product)),
          },
          { key: "rate", label: "INR / unit" },
          { key: "validFrom", label: "From" },
          { key: "validTo", label: "To" },
          {
            key: "active",
            label: "Status",
            render: (r) => (r.active ? "Active" : "Superseded"),
          },
          {
            key: "actor",
            label: "Changed by",
            render: (r) => label(obj(r.actor)),
          },
        ]}
      />
      {role === "OWNER" && (
        <section className="panel record-detail">
          <h2>Revise customer rate</h2>
          <CommandForm
            type="setCustomerRate"
            fields={[
              {
                name: "customerId",
                label: "Customer",
                type: "select",
                options: choices(catalog.customers),
                required: true,
              },
              {
                name: "productId",
                label: "Product",
                type: "select",
                options: choices(catalog.products),
                required: true,
              },
              text("rate", "Rate (INR / unit)"),
              {
                name: "validFrom",
                label: "Valid from",
                type: "date",
                required: true,
              },
              { name: "validTo", label: "Valid to (optional)", type: "date" },
              text("reason", "Change reason"),
            ]}
            onSaved={reload}
            confirmation="Save the new rate schedule? Confirmed orders keep their locked rate."
          />
        </section>
      )}
      <section className="panel record-detail">
        <h2>Rate revision history</h2>
        {rows(value.history).map((h) => (
          <details key={h.id}>
            <summary>
              {label(obj(h.product))} | {str(h.createdAt)} |{" "}
              {label(obj(h.actor))} | {str(h.reason)}
            </summary>
            <JsonHistory value={{ before: h.oldValues, after: h.newValues }} />
          </details>
        ))}
      </section>
    </>
  );
}
export { text, choices };
