import { describe, it, expect } from "vitest";
import { can, roles, permissions } from "../../src/lib/permissions";
describe("server permission matrix", () => {
  it.each(roles)("%s has dashboard access", (role) =>
    expect(can(role, "dashboard")).toBe(true),
  );
  it.each(["SALES", "DRIVER", "ACCOUNTANT"])("%s cannot view audit", (role) =>
    expect(can(role, "audit")).toBe(false),
  );
  it("restricts operational workspaces", () => {
    expect(can("DRIVER", "accounts")).toBe(false);
    expect(can("SALES", "deliveries")).toBe(false);
    expect(can("ACCOUNTANT", "sales")).toBe(false);
  });
  it("allows owner access to all implemented workspaces", () => {
    for (const key of Object.keys(permissions))
      expect(can("OWNER", key as keyof typeof permissions)).toBe(true);
  });
  it("fails closed for an unknown role", () => {
    for (const key of Object.keys(permissions))
      expect(can("ADMIN", key as keyof typeof permissions)).toBe(false);
  });
});
