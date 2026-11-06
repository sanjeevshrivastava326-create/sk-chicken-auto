export type Row = { id: string; [key: string]: unknown };
export type Catalog = {
  products: Row[];
  customers: Row[];
  suppliers: Row[];
  drivers: Row[];
};
export const str = (value: unknown) =>
  value === null || value === undefined ? "" : String(value);
export const rows = (value: unknown) =>
  Array.isArray(value) ? (value as Row[]) : [];
export const obj = (value: unknown) =>
  value && typeof value === "object" ? (value as Row) : { id: "" };
export const label = (r: Row) => str(r.name || r.reference || r.code || r.id);
