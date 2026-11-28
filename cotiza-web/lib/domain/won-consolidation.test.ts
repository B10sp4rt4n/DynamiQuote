import { expect, it } from "vitest";
import { applicableRules, mayApprove, mayOverrideAcceptanceDate, winActionSchema, winPolicySchema, type WinRule } from "./won-consolidation";
export const finance: WinRule = { id: "finance", label: "Finanzas", approverRoles: ["admin"], approverUserIds: [], allowSelfApproval: false,
  evidenceRequired: true, allowWaiver: false, dependsOn: [], minimumAmount: null, currency: null };
it("accepts the minimum policy and rejects duplicate, unknown and circular prerequisites", () => {
  expect(winPolicySchema.safeParse({ rules: [] }).success).toBe(true);
  for (const rules of [[finance, finance], [{ ...finance, dependsOn: ["missing"] }], [{ ...finance, dependsOn: ["finance"] }],
    [{ ...finance, dependsOn: ["legal"] }, { ...finance, id: "legal", dependsOn: ["finance"] }]]) {
    expect(winPolicySchema.safeParse({ rules }).success).toBe(false);
  }
});
it("does not assume exchange rates or let a missing responsible authorize", () => {
  const rule = { ...finance, minimumAmount: 100, currency: "MXN" as const };
  expect(applicableRules({ rules: [rule] }, 99, "MXN")).toEqual([]);
  expect(applicableRules({ rules: [rule] }, 100, "MXN")).toHaveLength(1);
  expect(() => applicableRules({ rules: [rule] }, 100, "USD")).toThrow("moneda");
  expect(mayApprove(finance, { userId: "seller", userRole: "admin", isSuperAdmin: false }, "seller")).toBe(false);
  expect(mayApprove(finance, { userId: "admin", userRole: "admin", isSuperAdmin: false }, null)).toBe(false);
  expect(mayApprove(finance, { userId: "super", userRole: "superadmin", isSuperAdmin: true }, "seller")).toBe(false);
});

it("accepts only bounded exception reasons and keeps authorization metadata server-owned", () => {
  const input = { action: "accept", expectedRevision: 0, expectedPolicyRevision: 0, acceptedOn: "2026-10-29", evidence: "Cliente aceptó" };
  expect(winActionSchema.parse({ ...input, closeDateOverrideReason: "  Registro tardío de aceptación original  " })).toMatchObject({ closeDateOverrideReason: "Registro tardío de aceptación original" });
  for (const reason of ["", "corto", "x".repeat(1001)]) expect(winActionSchema.safeParse({ ...input, closeDateOverrideReason: reason }).success).toBe(false);
  for (const key of ["acceptanceDateOverride", "authorizedByUserId", "authorizerRole"]) expect(winActionSchema.safeParse({ ...input, [key]: "owner" }).success).toBe(false);
  for (const userRole of ["owner", "admin", "superadmin"] as const) expect(mayOverrideAcceptanceDate({ userId: "actor", userRole, isSuperAdmin: false })).toBe(true);
  expect(mayOverrideAcceptanceDate({ userId: "actor", userRole: "user", isSuperAdmin: true })).toBe(false);
});
