import { str } from "@/components/trading/types";
export function csvCell(value: unknown) {
  let v = str(value);
  if (/^[\s]*[=+@-]/.test(v) && !/^[-+]?\d+(\.\d+)?$/.test(v)) v = "'" + v;
  return '"' + v.replaceAll('"', '""') + '"';
}
