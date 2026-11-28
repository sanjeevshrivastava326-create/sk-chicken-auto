export const roles = ["OWNER", "SALES", "DRIVER", "ACCOUNTANT"] as const;
export type Role = (typeof roles)[number];
export const permissions = {
  dashboard: roles,
  trading: ["OWNER", "SALES", "ACCOUNTANT"],
  purchaseRead: ["OWNER", "ACCOUNTANT"],
  tripRead: ["OWNER", "DRIVER", "ACCOUNTANT"],
  sales: ["OWNER", "SALES"],
  deliveries: ["OWNER", "DRIVER"],
  accounts: ["OWNER", "ACCOUNTANT"],
  audit: ["OWNER"],
  ai: ["OWNER"],
  inbox: ["OWNER"],
  book: roles,
  bookAdmin: ["OWNER", "ACCOUNTANT"],
} as const;
export type Permission = keyof typeof permissions;
export function can(role: string, permission: Permission): boolean {
  return (permissions[permission] as readonly string[]).includes(role);
}
