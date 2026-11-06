import { db } from "../db";
import { check, date } from "../trading/validation";
import { businessDate } from "../trading/math";
export async function readClosing(
  actorId: string,
  resource: string,
  o: { id?: string; date?: string } = {},
) {
  const a = await db.user.findUnique({ where: { id: actorId } });
  check(a?.active, "Unauthorised", 401);
  check(
    ["OWNER", "ACCOUNTANT"].includes(a.role),
    "Closing access forbidden",
    403,
  );
  const day = date.parse(o.date ?? o.id ?? businessDate());
  if (resource === "history")
    return db.closingEvent.findMany({
      where: { date: day },
      orderBy: { sequence: "asc" },
    });
  check(resource === "day", "Closing resource not found", 404);
  return db.$transaction(async (tx) => {
    const [state] = await tx.$queryRaw<
      Record<string, unknown>[]
    >`SELECT * FROM "ClosingState" WHERE date=${day}`;
    const [s] = await tx.$queryRaw<
      { snapshot: unknown }[]
    >`SELECT closing_snapshot(${day}) snapshot`;
    return {
      state: state ?? null,
      snapshot: s.snapshot,
      denominations: await tx.cashDenomination.findMany({
        select: { value: true },
      }),
      history: await tx.closingEvent.findMany({
        where: { date: day },
        orderBy: { sequence: "asc" },
      }),
    };
  });
}
