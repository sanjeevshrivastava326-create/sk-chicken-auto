"use client";
import { useState } from "react";
import { CommandForm, LinesEditor, DataTable, JsonHistory } from "./common";
import { type Catalog, type Row, rows, str, obj, label } from "./types";
import { text, choices } from "./masters";
export function Orders({
  data,
  catalog,
  role,
  reload,
  initialId,
}: {
  data: unknown;
  catalog: Catalog;
  role: string;
  reload: () => void;
  initialId?: string;
}) {
  const [selected, setSelected] = useState(initialId ?? "");
  const [edit, setEdit] = useState(false),
    [create, setCreate] = useState(false);
  const records = rows(data);
  const order = records.find((r) => r.id === selected);
  const mayWrite = ["OWNER", "SALES"].includes(role);
  return (
    <>
      <div className="section-title">
        <h2>Sales orders</h2>
        {mayWrite && (
          <button
            className="primary"
            onClick={() => {
              setSelected("");
              setEdit(false);
              setCreate(true);
            }}
          >
            + New order
          </button>
        )}
      </div>
      <p className="muted">
        Provisional order values exclude tax and are not collections or realised
        revenue.
      </p>
      <DataTable
        data={records}
        columns={[
          { key: "reference", label: "Order" },
          {
            key: "customer",
            label: "Customer",
            render: (r) => label(obj(r.customer)),
          },
          { key: "deliveryDate", label: "Delivery date" },
          { key: "status", label: "Status" },
          { key: "provisionalValue", label: "Provisional INR" },
        ]}
        onSelect={(r) => {
          setSelected(r.id);
          setCreate(false);
          setEdit(false);
        }}
      />
      {(create || (order && edit)) && (
        <OrderForm
          key={edit ? order?.id : "new"}
          order={edit ? order : undefined}
          catalog={catalog}
          onSaved={() => {
            setCreate(false);
            setEdit(false);
            reload();
          }}
        />
      )}
      {order && (
        <section className="panel record-detail">
          <h2>
            {str(order.reference)}{" "}
            <span className="status-pill">{str(order.status)}</span>
          </h2>
          <p>
            {label(obj(order.customer))} | {str(order.deliveryAddress)} |
            Delivery: {str(order.deliveryDate)}
          </p>
          <p>{str(order.notes)}</p>
          <DataTable
            data={rows(order.items)}
            columns={[
              {
                key: "product",
                label: "Product",
                render: (r) =>
                  label(obj(r.product)) + " [" + str(obj(r.product).unit) + "]",
              },
              { key: "quantity", label: "Ordered" },
              { key: "rate", label: "INR / unit" },
              {
                key: "rateLocked",
                label: "Rate",
                render: (r) => (r.rateLocked ? "Locked" : "Draft"),
              },
              { key: "rateSource", label: "Source" },
              { key: "reserved", label: "Reserved" },
              { key: "inTransit", label: "In transit" },
              { key: "delivered", label: "Delivered" },
              { key: "backorder", label: "Backorder" },
            ]}
          />
          {mayWrite && (
            <div className="action-stack">
              {["DRAFT", "CONFIRMED"].includes(str(order.status)) &&
                (role === "OWNER" || order.status === "DRAFT") && (
                  <button onClick={() => setEdit(true)}>Amend order</button>
                )}
              {order.status === "DRAFT" && (
                <CommandForm
                  type="confirmOrder"
                  base={{ id: order.id, version: order.version }}
                  onSaved={reload}
                  submit="Confirm and reserve"
                  confirmation="Lock agreed rates and reserve available stock? Any shortfall remains on backorder."
                />
              )}
              {!["DRAFT", "DELIVERED", "CANCELLED"].includes(
                str(order.status),
              ) && (
                <CommandForm
                  type="reserveOrder"
                  base={{ id: order.id, version: order.version }}
                  onSaved={reload}
                  submit="Refresh reservation"
                />
              )}
              {!["DELIVERED", "CANCELLED"].includes(str(order.status)) &&
                (role === "OWNER" || order.status === "DRAFT") && (
                  <CommandForm
                    type="cancelOrder"
                    base={{ id: order.id, version: order.version }}
                    fields={[text("reason", "Cancellation reason")]}
                    onSaved={reload}
                    submit="Cancel remaining demand"
                    confirmation="Cancel this order's remaining demand and release reservations? In-transit stock must be settled first."
                  />
                )}
            </div>
          )}
          <h3>Order change history</h3>
          {rows(order.history).map((h) => (
            <details key={h.id}>
              <summary>
                {str(h.action)} | {str(h.createdAt)} | {label(obj(h.actor))} |{" "}
                {str(h.reason)}
              </summary>
              <JsonHistory value={h.snapshot} />
            </details>
          ))}
        </section>
      )}
    </>
  );
}
function OrderForm({
  order,
  catalog,
  onSaved,
}: {
  order?: Row;
  catalog: Catalog;
  onSaved: () => void;
}) {
  const [customerId, setCustomer] = useState(str(order?.customerId));
  const customer = catalog.customers.find((c) => c.id === customerId);
  return (
    <section className="panel record-detail">
      <h2>{order ? "Amend order" : "Book a new order"}</h2>
      <CommandForm
        type="saveOrder"
        base={order ? { id: order.id, version: order.version } : {}}
        fields={[
          {
            name: "customerId",
            label: "Customer",
            type: "select",
            value: customerId,
            options: choices(catalog.customers),
            required: true,
            onChange: setCustomer,
          },
          {
            name: "addressId",
            label: "Delivery address",
            type: "select",
            value: str(order?.addressId),
            options: rows(customer?.addresses).map((a) => ({
              value: a.id,
              label: str(a.label) + ": " + str(a.address),
            })),
            required: true,
          },
          {
            name: "deliveryDate",
            label: "Expected delivery date",
            type: "date",
            value: str(order?.deliveryDate),
            required: true,
          },
          text("notes", "Order notes", order?.notes, false),
          text(
            "reason",
            "Booking / amendment reason",
            order ? "Customer requested amendment" : "New booking",
          ),
        ]}
        onSaved={onSaved}
        submit={order ? "Save amendment" : "Save draft"}
        confirmation={
          order
            ? "Record this amendment? Confirmed order amendments require Owner authority."
            : undefined
        }
      >
        <LinesEditor
          name="items"
          kind="order"
          options={choices(catalog.products)}
          initial={rows(order?.items)}
        />
      </CommandForm>
    </section>
  );
}
export function Purchases({
  data,
  catalog,
  role,
  reload,
  initialId,
}: {
  data: unknown;
  catalog: Catalog;
  role: string;
  reload: () => void;
  initialId?: string;
}) {
  const [selected, setSelected] = useState(initialId ?? ""),
    [create, setCreate] = useState(false),
    [edit, setEdit] = useState(false);
  const records = rows(data),
    purchase = records.find((p) => p.id === selected);
  return (
    <>
      <div className="section-title">
        <h2>Purchases and goods receipt</h2>
        {role === "OWNER" && (
          <button
            className="primary"
            onClick={() => {
              setSelected("");
              setCreate(true);
              setEdit(false);
            }}
          >
            + New purchase
          </button>
        )}
      </div>
      <p className="muted">
        Draft purchases do not add stock. Only posted actual receipts increase
        warehouse inventory.
      </p>
      <DataTable
        data={records}
        columns={[
          { key: "reference", label: "Purchase" },
          {
            key: "supplier",
            label: "Supplier",
            render: (r) => label(obj(r.supplier)),
          },
          { key: "supplierReference", label: "Supplier reference" },
          { key: "purchaseDate", label: "Date" },
          { key: "status", label: "Status" },
        ]}
        onSelect={(r) => {
          setSelected(r.id);
          setCreate(false);
          setEdit(false);
        }}
      />
      {(create || (edit && purchase)) && (
        <section className="panel record-detail">
          <h2>{edit ? "Amend purchase" : "New purchase"}</h2>
          <CommandForm
            key={edit ? purchase?.id : "new"}
            type="savePurchase"
            base={
              edit && purchase
                ? { id: purchase.id, version: purchase.version }
                : {}
            }
            fields={[
              {
                name: "supplierId",
                label: "Supplier",
                type: "select",
                options: choices(catalog.suppliers),
                value: edit ? str(purchase?.supplierId) : "",
                required: true,
              },
              text(
                "supplierReference",
                "Supplier reference",
                edit ? purchase?.supplierReference : "",
              ),
              {
                name: "purchaseDate",
                label: "Purchase date",
                type: "date",
                required: true,
                value: edit ? str(purchase?.purchaseDate) : "",
              },
              text(
                "notes",
                "Purchase notes",
                edit ? purchase?.notes : "",
                false,
              ),
              text(
                "reason",
                "Booking / adjustment reason",
                edit ? "Supplier correction" : "New purchase",
              ),
            ]}
            onSaved={() => {
              setCreate(false);
              setEdit(false);
              reload();
            }}
          >
            <LinesEditor
              name="items"
              kind="purchase"
              options={choices(catalog.products)}
              initial={edit ? rows(purchase?.items) : []}
            />
          </CommandForm>
        </section>
      )}
      {purchase && (
        <section className="panel record-detail">
          <h2>
            {str(purchase.reference)}{" "}
            <span className="status-pill">{str(purchase.status)}</span>
          </h2>
          <p>
            {label(obj(purchase.supplier))} | Supplier ref:{" "}
            {str(purchase.supplierReference)} | {str(purchase.purchaseDate)}
          </p>
          <p>
            Ordered cost: INR {str(purchase.orderedCost)} | Actual received
            cost: INR {str(purchase.receivedCost)}. No payment posted.
          </p>
          {rows(purchase.items).map((item) => (
            <article key={item.id} className="operation-card">
              <h3>
                {label(obj(item.product))} [{str(obj(item.product).unit)}]
              </h3>
              <p>
                Ordered: {str(item.quantity)} | Agreed cost: INR{" "}
                {str(item.rate)} / unit
              </p>
              <h4>Posted receipts</h4>
              {rows(item.receipts).map((r) => (
                <p key={r.id}>
                  {str(r.quantity)} received / {str(r.expectedQuantity)}{" "}
                  expected | Cost: INR {str(r.cost)} | Lot:{" "}
                  {str(obj(r.lot).reference)} | {str(r.createdAt)} |{" "}
                  {str(r.discrepancyReason)}
                </p>
              ))}
              {role === "OWNER" && purchase.status !== "RECEIVED" && (
                <CommandForm
                  type="postReceipt"
                  base={{ purchaseItemId: item.id }}
                  fields={[
                    text("quantity", "Actual received quantity"),
                    text(
                      "expectedQuantity",
                      "Expected quantity for this delivery",
                    ),
                    text("lotReference", "Unique lot / batch reference"),
                    text("reason", "Receipt discrepancy / notes", "", false),
                    text(
                      "measuredWeightKg",
                      "Actual measured kg (optional, no conversion)",
                      "",
                      false,
                    ),
                  ]}
                  onSaved={reload}
                  submit="Post goods receipt"
                  confirmation="Post actual received stock? Posted receipts cannot be edited; corrections require stock adjustment."
                />
              )}
            </article>
          ))}
          {role === "OWNER" && purchase.status === "DRAFT" && (
            <button onClick={() => setEdit(true)}>
              Amend unreceived purchase
            </button>
          )}
          <h3>Purchase adjustment history</h3>
          {rows(purchase.history).map((h) => (
            <details key={h.id}>
              <summary>
                {str(h.createdAt)} | {label(obj(h.actor))} | {str(h.reason)}
              </summary>
              <JsonHistory value={h.snapshot} />
            </details>
          ))}
        </section>
      )}
    </>
  );
}
