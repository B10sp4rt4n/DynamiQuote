import { describe, expect, it } from "vitest";
import { APPROVAL_TIME_POLICY, approvalTimePolicy, executionDeadline } from "../../scripts/approval-time.mjs";
import { buildApprovalUPL } from "../../scripts/approval-upl.mjs";

describe("versioned approval time", () => {
  const snapshot = { temporalPolicy: { ...APPROVAL_TIME_POLICY } };
  const requestEnd = "2026-12-01T05:05:00.000Z", decision = "2026-12-01T05:01:00.000Z";
  it("keeps historical permissions subject to their original request expiry", () => {
    expect(approvalTimePolicy({})).toBeNull();
    expect(executionDeadline({}, requestEnd, decision).toISOString()).toBe(requestEnd);
  });
  it("caps execution at twenty seconds and never extends request expiry", () => {
    expect(executionDeadline(snapshot, requestEnd, decision).toISOString()).toBe("2026-12-01T05:01:20.000Z");
    expect(executionDeadline(snapshot, "2026-12-01T05:01:05.000Z", decision).toISOString()).toBe("2026-12-01T05:01:05.000Z");
    expect(executionDeadline(snapshot, requestEnd, null).toISOString()).toBe(requestEnd);
  });
  it("rejects unknown or altered time policies instead of treating them as legacy", () => {
    for (const temporalPolicy of [null, {}, { ...APPROVAL_TIME_POLICY, execution_ms: 300_000 }, { ...APPROVAL_TIME_POLICY, extra: true }]) {
      expect(() => approvalTimePolicy({ temporalPolicy })).toThrow("Unsupported");
    }
  });
  it("rejects a transcript executing exactly at expiry even with valid state order", () => {
    const bundle = {
      tenant_id: "syn", case_id: "request:one", payload_hash: "hash",
      snapshot: { ...snapshot, tenantId: "syn", policy: "pilot", input: { kind: "purchase", approverUserId: "user_owner" } },
      events: [
        { event_type: "request.created", data: { payload_hash: "hash", request_expires_at_utc: requestEnd } },
        { event_type: "decision.approved", data: { payload_hash: "hash", decided_at_utc: decision, execution_expires_at_utc: "2026-12-01T05:01:20.000Z" } },
        { event_type: "purchase.simulated", data: { payload_hash: "hash", action_id: "one", kind: "purchase", simulated: true, execution_started_at_utc: "2026-12-01T05:01:20.000Z" } },
      ].map((r, i) => ({ sequence: i + 1, event_hash: `hash-${i}`, record: { ...r, event_id: `e-${i}`, case_id: "request:one", actors: [{ actor_id: "user_owner" }] } })),
    };
    expect(() => buildApprovalUPL(bundle)).toThrow("outside authorized window");
    bundle.events[2].record.data.execution_started_at_utc = "2026-12-01T05:01:19.999Z";
    expect(buildApprovalUPL(bundle).final_state).toBe("consumed");
  });
});
