"use client";
import { useState } from "react";
import Link from "next/link";
import { CommandForm, LinesEditor, DataTable, useResource } from "./common";
import { type Catalog, rows, str, obj, label } from "./types";
import { text, choices } from "./masters";
export function Stock({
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
  return (
    <>
      <h2>Stock reconciliation</h2>
      <p className="muted">
        Available = warehouse - reserved. Reservations are a subset of warehouse
        stock. Transit and returns pending receipt are outside the warehouse.
        FIFO lots retain purchase cost.
      </p>
      <DataTable
        data={rows(data)}
        columns={[
          { key: "name", label: "Product" },
          { key: "unit", label: "Unit" },
          { key: "netInbound", label: "Net inbound" },
          { key: "warehouse", label: "Warehouse" },
          { key: "reserved", label: "Reserved" },
          { key: "available", label: "Available" },
          { key: "historicalHolds", label: "Historical billing holds" },
          { key: "inTransit", label: "In transit" },
          { key: "returnPending", label: "Returns pending receipt" },
          { key: "delivered", label: "Delivered" },
          { key: "waste", label: "Loss / waste" },
          { key: "difference", label: "Unexplained difference" },
          ...(role !== "SALES"
            ? [{ key: "warehouseCost", label: "Warehouse cost INR" }]
            : []),
          {
            key: "id",
            label: "Ledger",
            render: (r) => <a href={"/movements?id=" + r.id}>Movements</a>,
          },
        ]}
      />
      {role === "OWNER" && (
        <section className="panel record-detail">
          <h2>Approved stock entry</h2>
          <p>
            Owner submission is the approval. Enter the observed quantity and
            reason; never overwrite a balance.
          </p>
          <CommandForm
            type="adjustStock"
            fields={[
              {
                name: "productId",
                label: "Product",
                type: "select",
                options: choices(catalog.products),
                required: true,
              },
              text("quantity", "Quantity / weight"),
              {
                name: "direction",
                label: "Direction",
                type: "select",
                value: "OUT",
                options: [
                  { value: "IN", label: "Increase warehouse stock" },
                  { value: "OUT", label: "Decrease available stock" },
                ],
                required: true,
              },
              {
                name: "kind",
                label: "Movement reason",
                type: "select",
                value: "ADJUSTMENT",
                options: [
                  "OPENING",
                  "ADJUSTMENT",
                  "DAMAGE",
                  "WASTAGE",
                  "MORTALITY",
                ].map((v) => ({ value: v, label: v })),
                required: true,
              },
              text("unitCost", "Unit cost (required for inbound)", "", false),
              text(
                "lotReference",
                "Unique lot reference (required for inbound)",
                "",
                false,
              ),
              text("reason", "Approval / count evidence reason"),
            ]}
            onSaved={reload}
            submit="Post approved movement"
            confirmation="Post this permanent stock movement? This must represent a verified physical count or documented loss."
          />
        </section>
      )}
    </>
  );
}
export function Movements({ data }: { data: unknown }) {
  return (
    <>
      <h2>Stock movement ledger</h2>
      <DataTable
        data={rows(data)}
        columns={[
          { key: "createdAt", label: "Posted at (UTC)" },
          {
            key: "product",
            label: "Product",
            render: (r) =>
              label(obj(r.product)) + " [" + str(obj(r.product).unit) + "]",
          },
          {
            key: "lot",
            label: "Lot",
            render: (r) => str(obj(r.lot).reference),
          },
          { key: "from", label: "From" },
          { key: "to", label: "To" },
          { key: "quantity", label: "Quantity" },
          { key: "kind", label: "Kind" },
          { key: "sourceId", label: "Source record" },
          { key: "reason", label: "Reason" },
          {
            key: "actor",
            label: "Posted by",
            render: (r) => label(obj(r.actor)),
          },
        ]}
      />
    </>
  );
}
export function Trips({
  data,
  catalog,
  role,
  reload,
  userId,
}: {
  data: unknown;
  catalog: Catalog;
  role: string;
  reload: () => void;
  userId: string;
}) {
  const [select, setSelect] = useState("");
  const [orderSearch, setOrderSearch] = useState("");
  const orders = useResource(
    role === "OWNER"
      ? "/api/trading/orders?q=" + encodeURIComponent(orderSearch)
      : "/api/trading/trips",
  );
  const tripRows = rows(data);
  const selected = tripRows.find((t) => t.id === select);
  const orderOptions = rows(orders.data)
    .filter((o) => !["DRAFT", "DELIVERED", "CANCELLED"].includes(str(o.status)))
    .flatMap((o) =>
      rows(o.items).map((i) => ({
        value: i.id,
        label:
          str(o.reference) +
          " | " +
          label(obj(o.customer)) +
          " | " +
          label(obj(i.product)) +
          " [" +
          str(obj(i.product).unit) +
          "] reserved " +
          str(i.reserved),
      })),
    );
  return (
    <>
      <h2>
        {role === "DRIVER"
          ? "My assigned deliveries"
          : "Trips and dispatch planning"}
      </h2>
      <p className="muted">
        Dates use Asia/Kolkata. Open a trip for loading details, addresses and
        customer acknowledgement.
      </p>
      <DataTable
        data={tripRows}
        columns={[
          { key: "reference", label: "Trip" },
          { key: "plannedDate", label: "Date" },
          { key: "vehicle", label: "Vehicle" },
          {
            key: "driver",
            label: "Driver",
            render: (r) => label(obj(r.driver)),
          },
          { key: "status", label: "Status" },
        ]}
        onSelect={(r) => setSelect(r.id)}
      />
      {selected && (
        <section className="panel record-detail printable-trip">
          <div className="section-title">
            <h2>{str(selected.reference)}</h2>
            <button onClick={() => window.print()}>
              Print loading summary
            </button>
          </div>
          <p>
            Vehicle: {str(selected.vehicle)} | Driver:{" "}
            {label(obj(selected.driver))} | {str(selected.plannedDate)} |{" "}
            {str(selected.status)}
          </p>
          {role === "OWNER" && selected.status !== "COMPLETED" && (
            <details className="no-print">
              <summary>Add a dispatch plan</summary>
              <p>
                One trip can load several orders. Only confirmation moves
                reserved stock into transit.
              </p>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  setOrderSearch(
                    String(
                      new FormData(event.currentTarget).get("orderSearch") ??
                        "",
                    ),
                  );
                }}
              >
                <label>
                  Find order by reference or customer
                  <input name="orderSearch" />
                </label>
                <button>Find order</button>
              </form>
              {orders.error && <p role="alert">{orders.error}</p>}
              <CommandForm
                type="planDispatch"
                base={{ tripId: selected.id }}
                onSaved={reload}
                submit="Save dispatch plan"
              >
                <LinesEditor
                  name="items"
                  kind="dispatch"
                  options={orderOptions}
                />
              </CommandForm>
            </details>
          )}
          {rows(selected.dispatches).map((dispatch) => (
            <article key={dispatch.id} className="operation-card">
              <h3>
                Dispatch {dispatch.id.slice(-8)}{" "}
                <span className="status-pill">{str(dispatch.status)}</span>
              </h3>
              <p>
                Confirmed at (UTC):{" "}
                {str(dispatch.confirmedAt) || "Not confirmed"}
              </p>
              {rows(dispatch.items).map((load) => {
                const item = obj(load.item),
                  order = obj(item.order),
                  product = obj(item.product),
                  delivery = obj(load.delivery);
                return (
                  <article key={load.id} className="delivery-card">
                    <h3>{label(obj(order.customer))}</h3>
                    <p>
                      <strong>{str(order.reference)}</strong> |{" "}
                      {str(order.deliveryAddress)}
                    </p>
                    <p>
                      Contact: {str(obj(order.customer).mobile)} | Expected:{" "}
                      {str(order.deliveryDate)}
                    </p>
                    <p>
                      {label(product)} [{str(product.unit)}] | Loaded:{" "}
                      <strong>{str(load.quantity)}</strong>
                    </p>
                    {delivery.id ? (
                      <>
                        <p>
                          Delivered: {str(delivery.delivered)} | Reported
                          return: {str(delivery.returned)} | Lost:{" "}
                          {str(delivery.lost)} | Unresolved:{" "}
                          {str(delivery.unresolved)}
                        </p>
                        <p>
                          Measured kg:{" "}
                          {str(delivery.measuredWeightKg) || "Not recorded"} |
                          Acknowledged by:{" "}
                          {str(delivery.acknowledgement) ||
                            "Rejected / not received"}
                        </p>
                        <p>
                          Server timestamp (UTC): {str(delivery.deliveredAt)} |{" "}
                          {str(delivery.reason)} | {str(delivery.notes)}
                        </p>
                      </>
                    ) : dispatch.status === "CONFIRMED" &&
                      ["OWNER", "DRIVER"].includes(role) ? (
                      <div className="no-print">
                        <CommandForm
                          type="deliver"
                          base={{ dispatchItemId: load.id }}
                          fields={[
                            text(
                              "delivered",
                              "Actual delivered quantity",
                              load.quantity,
                            ),
                            text("returned", "Return quantity", "0"),
                            text("lost", "Lost / damaged quantity", "0"),
                            text("unresolved", "Unresolved quantity", "0"),
                            text(
                              "measuredWeightKg",
                              "Actual delivered kg (optional)",
                              "",
                              false,
                            ),
                            text(
                              "acknowledgement",
                              "Customer acknowledgement (name; required if delivered)",
                              "",
                              false,
                            ),
                            text(
                              "reason",
                              "Return / shortage / rejection reason",
                              "",
                              false,
                            ),
                            text("notes", "Delivery notes", "", false),
                          ]}
                          onSaved={reload}
                          submit="Confirm delivery outcome"
                          confirmation="Confirm actual delivery quantities? This outcome is permanent; the total must equal the load."
                          draftKey={"skc:delivery:v1:" + userId + ":" + load.id}
                        />
                        <Link className="button" href="/payments/collect">
                          Record collection
                        </Link>
                      </div>
                    ) : null}
                  </article>
                );
              })}
              {role === "OWNER" && dispatch.status === "DRAFT" && (
                <div className="no-print">
                  <CommandForm
                    type="confirmDispatch"
                    base={{ id: dispatch.id }}
                    onSaved={reload}
                    submit="Confirm dispatch and load stock"
                    confirmation="Confirm this load? Reserved warehouse stock will move into the driver's custody."
                  />
                  <CommandForm
                    type="cancelDispatch"
                    base={{ id: dispatch.id }}
                    fields={[text("reason", "Cancellation reason")]}
                    onSaved={reload}
                    submit="Cancel plan"
                    confirmation="Cancel this unposted dispatch plan?"
                  />
                </div>
              )}
            </article>
          ))}
        </section>
      )}
      {/* Opened trip first: it takes the sticky side slot and receives focus. */}
      {role === "OWNER" && (
        <section className="panel record-detail">
          <h2>Assign a trip</h2>
          <CommandForm
            type="createTrip"
            fields={[
              text("vehicle", "Vehicle registration / identification"),
              {
                name: "driverId",
                label: "Driver",
                type: "select",
                options: choices(catalog.drivers),
                required: true,
              },
              {
                name: "plannedDate",
                label: "Trip date",
                type: "date",
                required: true,
              },
            ]}
            onSaved={reload}
          />
        </section>
      )}
    </>
  );
}
export function Deliveries({
  data,
  role,
  reload,
}: {
  data: unknown;
  role: string;
  reload: () => void;
}) {
  return (
    <>
      <h2>Delivery history and discrepancies</h2>
      {!rows(data).length && <p>No delivery outcomes recorded yet.</p>}
      {rows(data).map((delivery) => {
        const load = obj(delivery.dispatchItem),
          item = obj(load.item),
          order = obj(item.order);
        return (
          <section className="panel record-detail" key={delivery.id}>
            <h3>
              {str(order.reference)} | {label(obj(order.customer))} |{" "}
              {label(obj(item.product))} [{str(obj(item.product).unit)}]
            </h3>
            <p>
              Loaded: {str(load.quantity)} | Delivered:{" "}
              {str(delivery.delivered)} | Returned: {str(delivery.returned)} |
              Lost: {str(delivery.lost)} | Unresolved at capture:{" "}
              {str(delivery.unresolved)}
            </p>
            <p>
              {str(delivery.deliveredAt)} UTC | Recorded by{" "}
              {label(obj(delivery.actor))} | {str(delivery.reason)}
            </p>
            <p>
              <strong>
                {obj(delivery.billingReadiness).invoiceReady
                  ? "Operationally invoice-ready"
                  : "Billing blocked"}
              </strong>{" "}
              | Ledger delivered:{" "}
              {str(obj(delivery.billingReadiness).ledgerDelivered)} |{" "}
              {role !== "DRIVER" && (
                <a href={"/exceptions?id=" + delivery.id}>Historical review</a>
              )}
            </p>
            {delivery.measuredWeightKg != null && (
              <p>
                Recorded measured weight: {str(delivery.measuredWeightKg)} kg
              </p>
            )}
            {obj(item.product).unit === "KG" &&
              delivery.measuredWeightKg != null &&
              Number(delivery.measuredWeightKg) !==
                Number(delivery.delivered) &&
              !obj(delivery.billingReadiness).invoiceReady && (
                <p className="notice">
                  Historical KG conflict: do not use this record for billing
                  until an authorised correction is documented. Original values
                  are preserved.
                </p>
              )}
            <p>
              Acknowledgement: {str(delivery.acknowledgement)} |{" "}
              {str(delivery.notes)}
            </p>
            {rows(delivery.discrepancies).map((d) => (
              <article className="operation-card" key={d.id}>
                <p>
                  <strong>
                    {str(d.kind)}: {str(d.quantity)}
                  </strong>{" "}
                  | {str(d.reason)} |{" "}
                  {d.resolvedAt ? "Resolved: " + str(d.resolution) : "Open"}
                </p>
                {d.kind === "LOST" &&
                  Boolean(d.resolvedAt) &&
                  Boolean(obj(d.resolver).role) &&
                  obj(d.resolver).role !== "OWNER" && (
                    <p className="notice">
                      Original legacy loss approval is preserved. See historical
                      exception review for the current Owner decision.
                    </p>
                  )}
                {role === "OWNER" && !d.resolvedAt && d.kind === "RETURNED" && (
                  <CommandForm
                    type="receiveReturn"
                    base={{ discrepancyId: d.id }}
                    fields={[
                      {
                        name: "outcome",
                        label: "Verified return condition",
                        type: "select",
                        value: "SALEABLE",
                        required: true,
                        options: [
                          {
                            value: "SALEABLE",
                            label: "Saleable - receive into warehouse",
                          },
                          {
                            value: "DAMAGED",
                            label: "Damaged - post loss, do not restock",
                          },
                        ],
                      },
                      text(
                        "reason",
                        "Physical return verification / condition",
                      ),
                    ]}
                    onSaved={reload}
                    submit="Verify and post return"
                    confirmation="Have you physically verified the quantity and condition of this returned stock?"
                  />
                )}
                {role === "OWNER" &&
                  !d.resolvedAt &&
                  ["UNRESOLVED", "LOST"].includes(str(d.kind)) && (
                    <CommandForm
                      type="resolveShortage"
                      base={{ discrepancyId: d.id }}
                      fields={[
                        {
                          name: "outcome",
                          label: "Verified outcome",
                          type: "select",
                          options: [
                            {
                              value: "RETURNED",
                              label:
                                "Return to warehouse pending physical receipt",
                            },
                            { value: "LOST", label: "Verified lost / damaged" },
                          ],
                          required: true,
                        },
                        text("reason", "Verification evidence and reason"),
                      ]}
                      onSaved={reload}
                      submit="Resolve shortage"
                      confirmation="Classify the whole unresolved quantity with this verified outcome?"
                    />
                  )}
              </article>
            ))}
          </section>
        );
      })}
    </>
  );
}
