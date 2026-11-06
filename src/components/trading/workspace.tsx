"use client";
import { useEffect, useRef, useState } from "react";
import { ErrorState, PageHeader, SkeletonRows } from "@/ui/kit";
import { useResource } from "./common";
import { type Catalog, obj, rows, str } from "./types";
import { Masters, Rates } from "./masters";
import { Orders, Purchases } from "./orders";
import { Exceptions } from "./exceptions";
import { Stock, Movements, Trips, Deliveries } from "./logistics";
export function TradingWorkspace({
  resource,
  role,
  userId,
  initialId,
}: {
  resource: string;
  role: string;
  userId: string;
  initialId?: string;
}) {
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState(""),
    [page, setPage] = useState(1),
    [date, setDate] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const debounced = (value: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setPage(1);
      setSearch(value.trim());
    }, 300);
  };
  const params = new URLSearchParams({ page: String(page) });
  if (search) params.set("q", search);
  if (filter) params.set("status", filter);
  if (initialId) params.set("id", initialId);
  if (date) params.set("date", date);
  const result = useResource(
    "/api/trading/" + resource + "?" + params.toString(),
  );
  const catalogResult = useResource(
    role === "DRIVER" ? "/api/trading/trips" : "/api/trading/catalog",
  );
  const raw = obj(catalogResult.data);
  const catalog: Catalog = {
    products: rows(raw.products),
    customers: rows(raw.customers),
    suppliers: rows(raw.suppliers),
    drivers: rows(raw.drivers),
  };
  const reload = () => {
    result.reload();
    catalogResult.reload();
  };
  const title: Record<string, string> = {
    exceptions: "Historical exception review",
    customers: "Customers",
    suppliers: "Suppliers",
    products: "Products",
    rates: "Rate management",
    orders: "Sales orders",
    purchases: "Purchases & receipts",
    stock: "Inventory",
    movements: "Stock movements",
    trips: "Dispatch & delivery",
    deliveries: "Delivery history",
  };
  const area: Record<string, string> = {
    exceptions: "Control",
    customers: "Sales",
    rates: "Sales",
    orders: "Sales",
    products: "Sales",
    suppliers: "Purchasing and stock",
    purchases: "Purchasing and stock",
    stock: "Purchasing and stock",
    movements: "Purchasing and stock",
    trips: "Delivery",
    deliveries: "Delivery",
  };
  const description: Record<string, string> = {
    exceptions:
      "Historical conflicts stay billing-blocked until an evidence-backed Owner decision. Review history is immutable.",
    customers:
      "Customer accounts, delivery addresses, credit limits and payment terms.",
    suppliers: "Supplier accounts, payment terms and the products they supply.",
    products: "Products, units and default selling and purchase rates.",
    rates:
      "Customer-specific rates with validity periods and an audited revision history.",
    orders:
      "Book, confirm and track customer orders from reservation to delivery.",
    purchases: "Supplier purchases and goods receipts that create stock lots.",
    stock:
      "Available, reserved and in-transit stock by product, with approved adjustments.",
    movements: "Every stock movement with its source, lot and cost.",
    trips: "Plan trips, load dispatches and record delivery outcomes.",
    deliveries: "Confirmed deliveries, returns, shortages and discrepancies.",
  };
  // Records open beside the list on wide screens (split view); lists of
  // repeated panels (exceptions, delivery history) keep a single column.
  const split = !["exceptions", "deliveries", "movements"].includes(resource);
  return (
    <>
      <PageHeader
        eyebrow={area[resource]}
        title={title[resource]}
        description={description[resource]}
      />
      <div className="filters no-print">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(
              String(new FormData(e.currentTarget).get("search") ?? ""),
            );
          }}
        >
          <label>
            Search
            <input
              name="search"
              placeholder="Name, code or transaction reference"
              onChange={(e) => debounced(e.target.value)}
            />
          </label>
          <button>Search</button>
        </form>
        {["customers", "suppliers", "products"].includes(resource) && (
          <label>
            Status
            <select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
        )}
        {resource === "orders" && (
          <label>
            Order status
            <select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              {[
                "DRAFT",
                "CONFIRMED",
                "PARTIALLY_DISPATCHED",
                "DISPATCHED",
                "PARTIALLY_DELIVERED",
                "DELIVERED",
                "CANCELLED",
                "EXCEPTION",
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        )}
        {resource === "trips" && (
          <label>
            Trip date (blank = all assigned)
            <input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setPage(1);
              }}
            />
          </label>
        )}
        <button onClick={reload}>Refresh</button>
      </div>
      {result.error || catalogResult.error ? (
        <ErrorState
          message={result.error || catalogResult.error}
          onRetry={reload}
        />
      ) : (result.loading && !result.data) ||
        (catalogResult.loading && !catalogResult.data) ? (
        <SkeletonRows rows={8} cols={5} />
      ) : (
        <div className={split ? "workspace-body split" : "workspace-body"}>
          {["customers", "suppliers", "products"].includes(resource) && (
            <Masters
              resource={resource}
              data={result.data}
              catalog={catalog}
              role={role}
              reload={reload}
            />
          )}
          {resource === "exceptions" && (
            <Exceptions data={result.data} role={role} reload={reload} />
          )}
          {resource === "rates" && (
            <Rates
              data={result.data}
              catalog={catalog}
              role={role}
              reload={reload}
            />
          )}
          {resource === "orders" && (
            <Orders
              data={result.data}
              catalog={catalog}
              role={role}
              reload={reload}
              initialId={initialId}
            />
          )}
          {resource === "purchases" && (
            <Purchases
              data={result.data}
              catalog={catalog}
              role={role}
              reload={reload}
              initialId={initialId}
            />
          )}
          {resource === "stock" && (
            <Stock
              data={result.data}
              catalog={catalog}
              role={role}
              reload={reload}
            />
          )}
          {resource === "movements" && <Movements data={result.data} />}
          {resource === "trips" && (
            <Trips
              data={result.data}
              catalog={catalog}
              role={role}
              userId={userId}
              reload={reload}
            />
          )}
          {resource === "deliveries" && (
            <Deliveries data={result.data} role={role} reload={reload} />
          )}
        </div>
      )}
      <div className="pagination no-print">
        <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
          Previous page
        </button>
        <span>Page {page} | Up to 50 records per page</span>
        <button
          disabled={
            resource === "rates"
              ? rows(obj(result.data).rates).length < 50 &&
                rows(obj(result.data).history).length < 50
              : rows(result.data).length < 50
          }
          onClick={() => setPage((p) => p + 1)}
        >
          Next page
        </button>
      </div>
      <p className="notice">
        Enter whole numbers for pieces and up to three decimal places for
        kilograms. Reports keep pieces and kilograms separate.{" "}
        {str(role) === "ACCOUNTANT" ? "Accountant access is read-only." : ""}
      </p>
    </>
  );
}
