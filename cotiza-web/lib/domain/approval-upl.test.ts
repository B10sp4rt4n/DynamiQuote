import { describe, expect, it } from "vitest";
import { buildApprovalUPL } from "../../scripts/approval-upl.mjs";

function history(types: string[]) {
  return {
    tenant_id: "synthetic-tenant", case_id: "request:synthetic", payload_hash: "content-hash",
    snapshot: { tenantId: "synthetic-tenant", policy: "synthetic-policy", input: { kind: "purchase", approverUserId: "user_approver" } },
    events: types.map((type, i) => ({ sequence: i + 1, event_hash: `source-hash-${i}`,
      record: { event_id: `event-${i}`, case_id: "request:synthetic", event_type: type,
        actors: [{ actor_id: "user_approver" }], data: { payload_hash: "content-hash", kind: "purchase", action_id: "synthetic", simulated: true } } })),
  };
}
describe("UPL request history contract", () => {
  it.each(["request.cancelled", "request.expired", "request.invalidated", "decision.rejected"])("refuses execution after %s", terminal => {
    const types = terminal === "decision.rejected" ? ["request.created", terminal, "purchase.simulated"]
      : ["request.created", "decision.approved", terminal, "purchase.simulated"];
    expect(() => buildApprovalUPL(history(types))).toThrow("UPL: execution without applicable approval");
  });
  it.each(["request.cancelled", "request.expired", "request.invalidated"])("does not invent a user rejection for %s", terminal => {
    const result = buildApprovalUPL(history(["request.created", terminal]));
    expect(result.transitions[1].decision_subject_id).toBeNull();
    expect(result.transitions[1].decision_evidence).toBe("not_applicable");
  });
  it("preserves unknown time and declares the limits of a derived projection", () => {
    const result = buildApprovalUPL(history(["request.created", "decision.rejected"]));
    expect(result.final_state).toBe("rejected");
    expect(result.transitions[0].temporal).toMatchObject({ occurred_at_utc: null, external_timestamp: "not_verified" });
    expect(result.transitions[1].relations).toEqual([{ predicate: "follows", target_id: "event-0" }]);
    expect(result.projection).toBe("derived_from_source_events");
  });
  it("rejects duplicate identities, mixed companies and unsupported events", () => {
    const duplicate = history(["request.created", "decision.approved"]);
    duplicate.events[1].record.event_id = duplicate.events[0].record.event_id;
    expect(() => buildApprovalUPL(duplicate)).toThrow("duplicate");
    const mixed = history(["request.created"]); mixed.tenant_id = "other";
    expect(() => buildApprovalUPL(mixed)).toThrow("context");
    expect(() => buildApprovalUPL(history(["request.created", "unknown.event"]))).toThrow("unsupported");
  });
  it("rejects repeat decisions and repeat consumption", () => {
    expect(() => buildApprovalUPL(history(["request.created", "decision.approved", "decision.rejected"]))).toThrow("pending");
    expect(() => buildApprovalUPL(history(["request.created", "decision.approved", "purchase.simulated", "purchase.simulated"]))).toThrow("applicable approval");
  });
});
