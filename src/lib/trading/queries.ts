import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { check } from "./validation";
import { mayRead, stockBalance } from "./service";
import { D, sum, lineValue, businessDate, dayRange } from "./math";
import { deliveryReadiness } from "./billing-readiness";
type Options = {
  id?: string;
  q?: string;
  status?: string;
  page?: number;
  date?: string;
};
const productSelect = { id: true, name: true, code: true, unit: true } as const;
const tripSelect = {
  id: true,
  reference: true,
  vehicle: true,
  plannedDate: true,
  status: true,
  driverId: true,
  driver: { select: { id: true, name: true } },
  dispatches: {
    select: {
      id: true,
      status: true,
      confirmedAt: true,
      items: {
        select: {
          id: true,
          quantity: true,
          measuredWeightKg: true,
          delivery: { include: { discrepancies: true } },
          item: {
            select: {
              id: true,
              product: { select: productSelect },
              order: {
                select: {
                  id: true,
                  reference: true,
                  deliveryAddress: true,
                  deliveryDate: true,
                  customer: { select: { id: true, name: true, mobile: true } },
                },
              },
            },
          },
        },
      },
    },
  },
} as const;
export async function readTrading(
  actorId: string,
  resource: string,
  options: Options = {},
) {
  return db.$transaction(
    async (tx) => {
      const actor = await tx.user.findUnique({ where: { id: actorId } });
      check(actor?.active, "Unauthorised", 401);
      check(
        resource === "dashboard" || mayRead(actor.role, resource),
        "Forbidden",
        403,
      );
      const search = options.q?.slice(0, 100) ?? "";
      const skip = Math.max(0, (options.page ?? 1) - 1) * 50;
      const page = { take: 50, skip };
      const whereName = {
        ...(options.id ? { id: options.id } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" as const } },
                { code: { contains: search, mode: "insensitive" as const } },
              ],
            }
          : {}),
        ...(options.status === "active"
          ? { active: true }
          : options.status === "inactive"
            ? { active: false }
            : {}),
      };
      switch (resource) {
        case "billing-readiness": {
          check(options.id, "A delivery ID is required", 422);
          return deliveryReadiness(tx, [options.id]);
        }
        case "exceptions": {
          const issues = await tx.historicalException.findMany({
            where: {
              ...(options.id
                ? { OR: [{ id: options.id }, { deliveryId: options.id }] }
                : {}),
              ...(search
                ? {
                    OR: [
                      { sourceId: { contains: search } },
                      { deliveryId: { contains: search } },
                      { kind: { contains: search, mode: "insensitive" } },
                    ],
                  }
                : {}),
            },
            include: {
              reviews: {
                orderBy: { sequence: "desc" },
                include: { reviewer: { select: { name: true } } },
              },
              delivery: {
                include: {
                  dispatchItem: {
                    include: {
                      item: {
                        include: {
                          product: { select: productSelect },
                          order: { select: { reference: true } },
                        },
                      },
                    },
                  },
                },
              },
            },
            orderBy: [{ detectedAt: "desc" }, { id: "desc" }],
            ...page,
          });
          const gates = await deliveryReadiness(
            tx,
            issues.map((e) => e.deliveryId),
          );
          return issues.map((e) => ({
            ...e,
            status: e.reviews[0]?.status ?? "FLAGGED",
            sequence: e.reviews[0]?.sequence ?? 0,
            billingReadiness: gates.find((g) => g.deliveryId === e.deliveryId),
          }));
        }
        case "customers":
          return tx.customer.findMany({
            where: whereName,
            include: {
              addresses: { where: { active: true } },
              rates: { include: { product: { select: productSelect } } },
              orders: {
                take: 20,
                orderBy: { createdAt: "desc" },
                select: {
                  id: true,
                  reference: true,
                  status: true,
                  deliveryDate: true,
                },
              },
            },
            orderBy: { name: "asc" },
            ...page,
          });
        case "suppliers":
          return tx.supplier.findMany({
            where: whereName,
            include: {
              products: { include: { product: { select: productSelect } } },
              purchases: {
                take: 20,
                orderBy: { createdAt: "desc" },
                select: {
                  id: true,
                  reference: true,
                  supplierReference: true,
                  status: true,
                },
              },
            },
            orderBy: { name: "asc" },
            ...page,
          });
        case "products": {
          const products = await tx.product.findMany({
            where: whereName,
            orderBy: { name: "asc" },
            ...page,
          });
          return products.map((p) =>
            actor.role === "SALES" ? { ...p, purchaseRate: undefined } : p,
          );
        }
        case "rates": {
          const rates = await tx.customerRate.findMany({
            where: {
              ...(options.id ? { productId: options.id } : {}),
              ...(search
                ? {
                    OR: [
                      {
                        product: {
                          name: { contains: search, mode: "insensitive" },
                        },
                      },
                      {
                        product: {
                          code: { contains: search, mode: "insensitive" },
                        },
                      },
                      {
                        customer: {
                          name: { contains: search, mode: "insensitive" },
                        },
                      },
                    ],
                  }
                : {}),
            },
            include: {
              customer: { select: { id: true, name: true } },
              product: { select: productSelect },
              actor: { select: { name: true } },
            },
            orderBy: { createdAt: "desc" },
            ...page,
          });
          const history = await tx.rateHistory.findMany({
            where: {
              ...(options.id ? { productId: options.id } : {}),
              ...(actor.role === "SALES" ? { customerId: { not: null } } : {}),
              ...(search
                ? {
                    OR: [
                      {
                        product: {
                          name: { contains: search, mode: "insensitive" },
                        },
                      },
                      {
                        product: {
                          code: { contains: search, mode: "insensitive" },
                        },
                      },
                      {
                        customer: {
                          name: { contains: search, mode: "insensitive" },
                        },
                      },
                    ],
                  }
                : {}),
            },
            include: {
              product: { select: productSelect },
              actor: { select: { name: true } },
            },
            orderBy: { createdAt: "desc" },
            ...page,
          });
          return { rates, history };
        }
        case "orders": {
          if (options.status)
            check(
              [
                "DRAFT",
                "CONFIRMED",
                "PARTIALLY_DISPATCHED",
                "DISPATCHED",
                "PARTIALLY_DELIVERED",
                "DELIVERED",
                "CANCELLED",
                "EXCEPTION",
              ].includes(options.status),
              "Invalid order status",
              422,
            );
          const orders = await tx.salesOrder.findMany({
            where: {
              ...(options.id ? { id: options.id } : {}),
              ...(search
                ? {
                    OR: [
                      { reference: { contains: search, mode: "insensitive" } },
                      {
                        customer: {
                          name: { contains: search, mode: "insensitive" },
                        },
                      },
                    ],
                  }
                : {}),
              ...(options.status
                ? {
                    status:
                      options.status as Prisma.EnumOrderStatusFilter["equals"],
                  }
                : {}),
            },
            include: {
              customer: { select: { id: true, name: true } },
              address: true,
              items: {
                where: { voided: false },
                include: {
                  product: { select: productSelect },
                  reservations: true,
                  dispatchItems: {
                    include: {
                      movements: {
                        select: { from: true, to: true, quantity: true },
                      },
                      dispatch: { select: { status: true } },
                      delivery: { include: { discrepancies: true } },
                    },
                  },
                },
              },
              history: {
                include: { actor: { select: { name: true } } },
                orderBy: { createdAt: "desc" },
              },
            },
            orderBy: { createdAt: "desc" },
            ...page,
          });
          return orders.map((o) => ({
            ...o,
            provisionalValue: sum(
              o.items.map((i) => lineValue(i.quantity, i.rate)),
            ).toFixed(2),
            items: o.items.map((i) => {
              const dispatched = i.dispatchItems.filter(
                (d) => d.dispatch.status === "CONFIRMED",
              );
              const delivered = sum(
                dispatched.map((d) =>
                  sum(
                    d.movements
                      .filter((m) => m.to === "DELIVERED")
                      .map((m) => m.quantity),
                  ).minus(
                    sum(
                      d.movements
                        .filter((m) => m.from === "DELIVERED")
                        .map((m) => m.quantity),
                    ),
                  ),
                ),
              );
              const pending = sum(
                dispatched.filter((d) => !d.delivery).map((d) => d.quantity),
              ).plus(
                sum(
                  dispatched.flatMap(
                    (d) =>
                      d.delivery?.discrepancies
                        .filter(
                          (x) =>
                            ["UNRESOLVED", "LOST"].includes(x.kind) &&
                            !x.resolvedAt,
                        )
                        .map((x) => x.quantity) ?? [],
                  ),
                ),
              );
              return {
                ...i,
                delivered: delivered.toFixed(3),
                inTransit: pending.toFixed(3),
                reserved: sum(i.reservations.map((r) => r.quantity)).toFixed(3),
                backorder: Prisma.Decimal.max(
                  0,
                  i.quantity
                    .minus(delivered)
                    .minus(pending)
                    .minus(sum(i.reservations.map((r) => r.quantity))),
                ).toFixed(3),
              };
            }),
          }));
        }
        case "purchases": {
          const purchases = await tx.purchase.findMany({
            where: {
              ...(options.id ? { id: options.id } : {}),
              ...(search
                ? {
                    OR: [
                      { reference: { contains: search, mode: "insensitive" } },
                      {
                        supplierReference: {
                          contains: search,
                          mode: "insensitive",
                        },
                      },
                      {
                        supplier: {
                          name: { contains: search, mode: "insensitive" },
                        },
                      },
                    ],
                  }
                : {}),
              ...(options.status ? { status: options.status } : {}),
            },
            include: {
              supplier: { select: { id: true, name: true } },
              items: {
                where: { voided: false },
                include: {
                  product: { select: productSelect },
                  receipts: { include: { lot: true } },
                },
              },
              history: {
                include: { actor: { select: { name: true } } },
                orderBy: { createdAt: "desc" },
              },
            },
            orderBy: { createdAt: "desc" },
            ...page,
          });
          return purchases.map((p) => ({
            ...p,
            orderedCost: sum(
              p.items.map((i) => lineValue(i.quantity, i.rate)),
            ).toFixed(2),
            receivedCost: sum(
              p.items.flatMap((i) => i.receipts.map((r) => r.allocatedCost)),
            ).toFixed(2),
            items: p.items.map((i) => ({
              ...i,
              receipts: i.receipts.map((r) => ({
                ...r,
                cost: r.allocatedCost.toFixed(2),
              })),
            })),
          }));
        }
        case "stock": {
          const products = await tx.product.findMany({
            where: whereName,
            orderBy: { name: "asc" },
            ...page,
          });
          const report = [];
          for (const p of products) {
            const b = await stockBalance(tx, p.id);
            const costMoves = await tx.stockMovement.groupBy({
              by: ["from", "to"],
              where: { productId: p.id },
              _sum: { costAmount: true },
            });
            const valuation = sum(
              costMoves
                .filter((m) => m.to === "WAREHOUSE")
                .map((m) => m._sum.costAmount ?? 0),
            ).minus(
              sum(
                costMoves
                  .filter((m) => m.from === "WAREHOUSE")
                  .map((m) => m._sum.costAmount ?? 0),
              ),
            );
            const [holds] = await tx.$queryRaw<
              { count: bigint }[]
            >`SELECT count(*) FROM "DeliveryBillingReadiness" b JOIN "DeliveryConfirmation" d ON d.id=b."deliveryId" JOIN "DispatchItem" l ON l.id=d."dispatchItemId" JOIN "SalesOrderItem" i ON i.id=l."orderItemId" WHERE i."productId"=${p.id} AND b."exceptionCount">0 AND NOT b."invoiceReady"`;
            report.push({
              historicalHolds: String(holds.count),
              id: p.id,
              name: p.name,
              code: p.code,
              unit: p.unit,
              warehouse: b.WAREHOUSE.toFixed(3),
              reserved: b.reserved.toFixed(3),
              available: b.available.toFixed(3),
              inTransit: b.TRANSIT.toFixed(3),
              returnPending: b.RETURN_PENDING.toFixed(3),
              delivered: b.DELIVERED.toFixed(3),
              waste: b.WASTE.toFixed(3),
              netInbound: b.EXTERNAL.negated().toFixed(3),
              difference: b.EXTERNAL.plus(b.WAREHOUSE)
                .plus(b.TRANSIT)
                .plus(b.RETURN_PENDING)
                .plus(b.DELIVERED)
                .plus(b.WASTE)
                .toFixed(3),
              ...(actor.role !== "SALES"
                ? { warehouseCost: valuation.toFixed(2) }
                : {}),
            });
          }
          return report;
        }
        case "movements": {
          const movements = await tx.stockMovement.findMany({
            where: {
              ...(options.id ? { productId: options.id } : {}),
              ...(search
                ? {
                    OR: [
                      { sourceId: { contains: search, mode: "insensitive" } },
                      { kind: { contains: search, mode: "insensitive" } },
                      {
                        lot: {
                          reference: { contains: search, mode: "insensitive" },
                        },
                      },
                      {
                        product: {
                          name: { contains: search, mode: "insensitive" },
                        },
                      },
                    ],
                  }
                : {}),
            },
            include: {
              product: { select: productSelect },
              lot: { select: { reference: true } },
              actor: { select: { name: true } },
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            ...page,
          });
          return movements.map((m) =>
            actor.role === "SALES" ? { ...m, costAmount: undefined } : m,
          );
        }
        case "trips":
          return tx.trip.findMany({
            where: {
              ...(search
                ? {
                    OR: [
                      {
                        reference: {
                          contains: search,
                          mode: "insensitive" as const,
                        },
                      },
                      {
                        vehicle: {
                          contains: search,
                          mode: "insensitive" as const,
                        },
                      },
                      {
                        driver: {
                          name: {
                            contains: search,
                            mode: "insensitive" as const,
                          },
                        },
                      },
                    ],
                  }
                : {}),
              ...(actor.role === "DRIVER" ? { driverId: actor.id } : {}),
              ...(options.id ? { id: options.id } : {}),
              ...(options.date ? { plannedDate: options.date } : {}),
              ...(options.status ? { status: options.status } : {}),
            },
            select: tripSelect,
            orderBy: [{ plannedDate: "desc" }, { createdAt: "desc" }],
            ...page,
          });
        case "deliveries": {
          const deliveries = await tx.deliveryConfirmation.findMany({
            where: {
              ...(search
                ? {
                    AND: [
                      {
                        dispatchItem: {
                          item: {
                            OR: [
                              {
                                product: {
                                  name: {
                                    contains: search,
                                    mode: "insensitive",
                                  },
                                },
                              },
                              {
                                order: {
                                  reference: {
                                    contains: search,
                                    mode: "insensitive",
                                  },
                                },
                              },
                              {
                                order: {
                                  customer: {
                                    name: {
                                      contains: search,
                                      mode: "insensitive",
                                    },
                                  },
                                },
                              },
                            ],
                          },
                        },
                      },
                    ],
                  }
                : {}),
              ...(actor.role === "DRIVER"
                ? {
                    dispatchItem: {
                      dispatch: { trip: { driverId: actor.id } },
                    },
                  }
                : {}),
              ...(options.id ? { id: options.id } : {}),
            },
            include: {
              discrepancies: {
                include: { resolver: { select: { name: true, role: true } } },
              },
              actor: { select: { name: true } },
              dispatchItem: {
                select: {
                  quantity: true,
                  item: {
                    select: {
                      product: { select: productSelect },
                      order: {
                        select: {
                          reference: true,
                          deliveryAddress: true,
                          customer: { select: { name: true } },
                        },
                      },
                    },
                  },
                },
              },
            },
            orderBy: { deliveredAt: "desc" },
            ...page,
          });
          const gates = await deliveryReadiness(
            tx,
            deliveries.map((d) => d.id),
          );
          return deliveries.map((d) => ({
            ...d,
            billingReadiness: gates.find((g) => g.deliveryId === d.id),
          }));
        }
        case "catalog": {
          check(actor.role !== "DRIVER", "Forbidden", 403);
          const products = await tx.product.findMany({
            where: { active: true },
            select: {
              ...productSelect,
              sellingRate: true,
              ...(actor.role !== "SALES" ? { purchaseRate: true } : {}),
            },
            orderBy: { name: "asc" },
          });
          return {
            products,
            customers: await tx.customer.findMany({
              where: { active: true },
              select: {
                id: true,
                name: true,
                addresses: { where: { active: true } },
              },
              orderBy: { name: "asc" },
            }),
            suppliers:
              actor.role !== "SALES"
                ? await tx.supplier.findMany({
                    where: { active: true },
                    include: { products: true },
                  })
                : [],
            drivers:
              actor.role === "OWNER"
                ? await tx.user.findMany({
                    where: { role: "DRIVER", active: true },
                    select: { id: true, name: true },
                  })
                : [],
          };
        }
        case "dashboard": {
          const today = options.date ?? businessDate();
          const day = dayRange(today);
          if (actor.role === "DRIVER") {
            const trips = await tx.trip.findMany({
              where: { driverId: actor.id, plannedDate: today },
              select: tripSelect,
            });
            const loads = trips.flatMap((t) =>
              t.dispatches
                .filter((d) => d.status === "CONFIRMED")
                .flatMap((d) => d.items),
            );
            return {
              demo: false,
              businessDate: today,
              metrics: {
                assignedTrips: String(trips.length),
                pendingDeliveries: String(
                  loads.filter((i) => !i.delivery).length,
                ),
                completedDeliveries: String(
                  loads.filter((i) => !!i.delivery).length,
                ),
                deliveryExceptions: String(
                  loads.filter((i) =>
                    i.delivery?.discrepancies.some((d) => !d.resolvedAt),
                  ).length,
                ),
              },
            };
          }
          const orders = await tx.salesOrder.count({
            where: { createdAt: day },
          });
          const confirmed = await tx.salesOrder.count({
            where: { status: { notIn: ["DRAFT", "CANCELLED", "DELIVERED"] } },
          });
          const drafts = await tx.salesOrder.count({
            where: { status: "DRAFT" },
          });
          const activeOrders = await tx.salesOrder.findMany({
            where: { status: { notIn: ["DRAFT", "CANCELLED", "DELIVERED"] } },
            include: {
              items: {
                where: { voided: false },
                include: {
                  dispatchItems: {
                    include: {
                      movements: {
                        select: { from: true, to: true, quantity: true },
                      },
                      dispatch: { select: { status: true } },
                      delivery: { include: { discrepancies: true } },
                    },
                  },
                },
              },
            },
          });
          const pendingDispatches = activeOrders.filter((o) =>
            o.items.some((i) => {
              const loads = i.dispatchItems.filter(
                (d) => d.dispatch.status === "CONFIRMED",
              );
              const delivered = sum(
                loads.map((d) =>
                  sum(
                    d.movements
                      .filter((m) => m.to === "DELIVERED")
                      .map((m) => m.quantity),
                  ).minus(
                    sum(
                      d.movements
                        .filter((m) => m.from === "DELIVERED")
                        .map((m) => m.quantity),
                    ),
                  ),
                ),
              );
              const transit = sum(
                loads.filter((d) => !d.delivery).map((d) => d.quantity),
              ).plus(
                sum(
                  loads.flatMap(
                    (d) =>
                      d.delivery?.discrepancies
                        .filter(
                          (x) =>
                            ["UNRESOLVED", "LOST"].includes(x.kind) &&
                            !x.resolvedAt,
                        )
                        .map((x) => x.quantity) ?? [],
                  ),
                ),
              );
              return i.quantity.minus(delivered).minus(transit).gt(0);
            }),
          ).length;
          const pending = await tx.dispatchItem.count({
            where: { dispatch: { status: "CONFIRMED" }, delivery: null },
          });
          const discrepancies = await tx.deliveryDiscrepancy.count({
            where: { resolvedAt: null },
          });
          const units: {
            PIECE: {
              available: ReturnType<typeof D>;
              delivered: ReturnType<typeof D>;
              received: ReturnType<typeof D>;
            };
            KG: {
              available: ReturnType<typeof D>;
              delivered: ReturnType<typeof D>;
              received: ReturnType<typeof D>;
            };
          } = {
            PIECE: { available: D(0), delivered: D(0), received: D(0) },
            KG: { available: D(0), delivered: D(0), received: D(0) },
          };
          const products = await tx.product.findMany({
            select: { id: true, unit: true },
          });
          const productUnits = new Map(products.map((p) => [p.id, p.unit]));
          const stockTotals = await tx.stockMovement.groupBy({
            by: ["productId", "from", "to"],
            _sum: { quantity: true },
          });
          const reservedTotals = await tx.stockReservation.groupBy({
            by: ["productId"],
            _sum: { quantity: true },
          });
          const dailyTotals = await tx.stockMovement.groupBy({
            by: ["productId", "from", "to", "kind"],
            where: { createdAt: day },
            _sum: { quantity: true },
          });
          for (const m of stockTotals) {
            const u = units[productUnits.get(m.productId)!];
            if (m.to === "WAREHOUSE")
              u.available = u.available.plus(m._sum.quantity ?? 0);
            if (m.from === "WAREHOUSE")
              u.available = u.available.minus(m._sum.quantity ?? 0);
          }
          for (const r of reservedTotals) {
            const u = units[productUnits.get(r.productId)!];
            u.available = u.available.minus(r._sum.quantity ?? 0);
          }
          for (const m of dailyTotals) {
            const u = units[productUnits.get(m.productId)!];
            if (m.to === "DELIVERED")
              u.delivered = u.delivered.plus(m._sum.quantity ?? 0);
            if (m.from === "DELIVERED")
              u.delivered = u.delivered.minus(m._sum.quantity ?? 0);
            if (m.kind === "GOODS_RECEIPT")
              u.received = u.received.plus(m._sum.quantity ?? 0);
          }
          const legacyIssues =
            actor.role === "SALES"
              ? []
              : await tx.$queryRaw<
                  { count: bigint }[]
                >`SELECT count(*) FROM "DeliveryBillingReadiness" b WHERE b."exceptionCount">0 AND NOT b."invoiceReady"`;
          const all = {
            ordersBookedToday: String(orders),
            confirmedOrders: String(confirmed),
            pendingConfirmations: String(drafts),
            pendingDispatches: String(pendingDispatches),
            pendingDeliveries: String(pending),
            stockDiscrepancies: String(discrepancies),
            availablePieces: units.PIECE.available.toFixed(0),
            availableKg: units.KG.available.toFixed(3),
            deliveredPiecesToday: units.PIECE.delivered.toFixed(0),
            deliveredKgToday: units.KG.delivered.toFixed(3),
            purchasedPiecesToday: units.PIECE.received.toFixed(0),
            purchasedKgToday: units.KG.received.toFixed(3),
          };
          return {
            demo: false,
            businessDate: today,
            legacyReviewCount: String(legacyIssues[0]?.count ?? 0),
            metrics:
              actor.role === "SALES"
                ? {
                    ordersBookedToday: all.ordersBookedToday,
                    pendingConfirmations: all.pendingConfirmations,
                    confirmedOrders: all.confirmedOrders,
                    availablePieces: all.availablePieces,
                    availableKg: all.availableKg,
                  }
                : all,
          };
        }
        default:
          check(false, "Resource not found", 404);
      }
    },
    { timeout: 30000, maxWait: 15000, isolationLevel: "RepeatableRead" },
  );
}
