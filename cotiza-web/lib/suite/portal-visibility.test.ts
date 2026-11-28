import { describe, expect, it } from "vitest";
import type { PortalOperation } from "./portal-types";
import { commercialClosure, isActiveOperation, portalOperations, portalSelection, portalView } from "./portal-visibility";

function operation(overrides: Partial<PortalOperation> = {}): PortalOperation {
  return { id: "test", number: "PROP-TEST-0302", client: "Cliente sintético", subject: "Prueba",
    opportunityId: null, draftId: "draft-test", uuid: null, total: "116.00", currency: "MXN", purpose: "Prueba",
    method: "PUE", commercialStatus: "approved", outcome: null, fiscalStatus: "Borrador fiscal",
    stage: "Borrador en Digestor", cancelled: false, fiscalAttention: "none", hasXml: false,
    cimaTotal: null, cimaCurrency: null, cimaStatus: null, statusCheckedAt: null, issues: [], events: [], ...overrides };
}

describe("CDC active and historical operations", () => {
  it("removes a discarded unissued proposal from active lists while preserving exact history", () => {
    const discarded = operation({ outcome: "discarded" });
    expect(portalOperations([discarded], "activas")).toEqual([]);
    expect(portalOperations([discarded], "historial")).toEqual([discarded]);
    expect(portalOperations([discarded], "todas")).toEqual([discarded]);
    expect(discarded.outcome).toBe("discarded");
  });
  it.each(["document", "review"] as const)("retains closed proposals with %s fiscal follow-up", fiscalAttention => {
    const closed = operation({ outcome: "discarded", fiscalAttention });
    expect(isActiveOperation(closed)).toBe(true);
    expect(portalOperations([closed], "historial")).toEqual([closed]);
  });
  it("archives a cancellation only when there is no remaining fiscal review", () => {
    expect(isActiveOperation(operation({ outcome: "won", cancelled: true }))).toBe(false);
    expect(isActiveOperation(operation({ outcome: "won", cancelled: true, fiscalAttention: "review" }))).toBe(true);
  });
  it("keeps commercial losses distinct from workflow rejection and expiry", () => {
    expect(commercialClosure(operation({ outcome: "lost" }))).toBe("Perdida");
    expect(isActiveOperation(operation({ outcome: "lost" }))).toBe(false);
    for (const commercialStatus of ["rejected", "expired", "draft"]) expect(isActiveOperation(operation({ commercialStatus }))).toBe(true);
  });
  it("uses current outcomes including reopening, without mutating the source collection", () => {
    const rows = [operation({ id: "discarded", outcome: "discarded" }), operation({ id: "active" })];
    expect(portalSelection(rows, "activas", undefined)).toBe("active");
    expect(portalSelection(rows, "historial", undefined)).toBe("discarded");
    const reopened = { ...rows[0], outcome: null };
    expect(portalOperations([reopened], "activas")).toEqual([reopened]);
    expect(rows).toHaveLength(2);
  });
  it.each(["discarded", "unknown", ""])("does not replace an explicit %s selection after refresh", id => {
    const rows = [operation({ id: "discarded", outcome: "discarded" }), operation({ id: "active" })];
    expect(portalSelection(rows, "activas", id)).toBe(id);
  });
  it("has a safe empty default and rejects ambiguous repeated operation parameters", () => {
    expect(portalSelection([], "activas", undefined)).toBeNull();
    expect(portalSelection([operation()], "activas", ["a", "b"])).toBeNull();
    expect(portalView("todas")).toBe("todas");
    expect(portalView("historial")).toBe("historial");
    expect(portalView(["historial"])).toBe("activas");
    expect(portalView("unrecognized")).toBe("activas");
  });
});
