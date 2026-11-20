// "simple" (default): the delivery book only. "full": every module, including
// orders, stock, invoices and ledgers (APP_MODE=full).
export const simpleMode = () => process.env.APP_MODE !== "full";
