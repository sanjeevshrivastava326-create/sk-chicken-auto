import { D, sum, lineValue } from "../trading/math";
import { check } from "../trading/validation";
export function invoiceAmounts(
  quantity: string,
  rate: string,
  discount: string,
  taxes: { cgst: string; sgst: string; igst: string; cess: string },
) {
  const gross = lineValue(quantity, rate),
    net = gross.minus(discount);
  check(net.gte(0), "Discount exceeds line value", 422);
  const tax = {
    cgst: net.times(taxes.cgst).div(100).toDecimalPlaces(2),
    sgst: net.times(taxes.sgst).div(100).toDecimalPlaces(2),
    igst: net.times(taxes.igst).div(100).toDecimalPlaces(2),
    cess: net.times(taxes.cess).div(100).toDecimalPlaces(2),
  };
  return { net, ...tax, total: net.plus(sum(Object.values(tax))) };
}
export function cumulativeAllocation(
  total: string,
  quantity: string,
  previousQuantity: string,
  newQuantity: string,
  previousCost: string,
) {
  return D(previousQuantity)
    .plus(newQuantity)
    .times(total)
    .div(quantity)
    .toDecimalPlaces(2)
    .minus(previousCost);
}
