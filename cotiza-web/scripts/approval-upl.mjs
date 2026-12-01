import { approvalTimePolicy, executionDeadline } from "./approval-time.mjs";

/** UPL projection of an existing request history. It does not rewrite source events
 * or claim an independent witness, trusted time, or a universal AUP runtime. */
export function buildApprovalUPL(bundle) {
  const fail = message => { throw Error(`UPL: ${message}`); };
  const snapshot = bundle.snapshot;
  if (!snapshot || snapshot.tenantId !== bundle.tenant_id || !snapshot.policy
    || !["purchase", "enrollment", "revocation"].includes(snapshot.input?.kind)) fail("invalid operation context");
  if (!Array.isArray(bundle.events) || !bundle.events.length) fail("empty history");
  const timePolicy = approvalTimePolicy(snapshot);
  const requestExpires = bundle.events[0].record.data?.request_expires_at_utc;
  let executionExpires = null, decidedAt = null;
  const timestamp = value => {
    if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) fail("missing or invalid temporal evidence");
    return Date.parse(value);
  };
  if (timePolicy) timestamp(requestExpires);
  let state = "uninitialized", previousId = null;
  const ids = new Set();
  const transitions = bundle.events.map((entry, index) => {
    const r = entry.record, type = r.event_type, before = state;
    if (entry.sequence !== index + 1 || !r.event_id || ids.has(r.event_id)
      || r.case_id !== bundle.case_id) fail("mixed, duplicate or unordered events");
    ids.add(r.event_id);
    if (!r.actors?.[0]?.actor_id) fail("missing event actor");
    if (index === 0) {
      if (type !== "request.created" || r.data?.payload_hash !== bundle.payload_hash) fail("missing original request");
      state = "pending";
    } else if (type === "decision.approved" || type === "decision.rejected") {
      if (state !== "pending" || r.actors[0].actor_id !== snapshot.input.approverUserId
        || r.data?.payload_hash !== bundle.payload_hash) fail("decision outside pending context");
      state = type === "decision.approved" ? "approved" : "rejected";
      if (timePolicy) {
        decidedAt = timestamp(r.data?.decided_at_utc);
        if (decidedAt >= timestamp(requestExpires)) fail("decision after request expiry");
        if (state === "approved") {
          executionExpires = executionDeadline(snapshot, requestExpires, r.data.decided_at_utc).getTime();
          if (timestamp(r.data.execution_expires_at_utc) !== executionExpires) fail("execution window mismatch");
        }
      }
    } else if (["request.cancelled", "request.expired", "request.invalidated"].includes(type)) {
      if (!["pending", "approved"].includes(state)) fail("terminal state cannot transition");
      if (type !== "request.invalidated" && r.data?.payload_hash !== bundle.payload_hash) fail("terminal content mismatch");
      state = { "request.cancelled": "cancelled", "request.expired": "expired", "request.invalidated": "invalidated" }[type];
    } else if (type === "purchase.simulated" || type === "authorization.applied") {
      if (state !== "approved" || r.data?.payload_hash !== bundle.payload_hash
        || r.data?.action_id !== bundle.case_id.slice("request:".length)
        || r.data?.kind !== snapshot.input.kind
        || (snapshot.input.kind === "purchase") !== (type === "purchase.simulated")
        || r.data?.simulated !== (snapshot.input.kind === "purchase")) fail("execution without applicable approval");
      if (timePolicy) {
        const executed = timestamp(r.data?.execution_started_at_utc);
        if (executionExpires == null || executed < decidedAt || executed >= executionExpires) fail("execution outside authorized window");
      }
      state = "consumed";
    } else fail("unsupported event type");
    const transition = {
      event_id: r.event_id, source_sequence: entry.sequence, source_event_hash: entry.event_hash,
      event_type: type, state_before: before, state_after: state,
      actor_id: r.actors[0].actor_id,
      decision_subject_id: type.startsWith("decision.") ? snapshot.input.approverUserId : null,
      temporal: { occurred_at_utc: r.occurred_at_utc ?? null, recorded_at_utc: r.recorded_at_utc ?? null,
        clock_source: "application_server", external_timestamp: "not_verified" },
      relations: previousId ? [{ predicate: "follows", target_id: previousId }] : [],
      decision_evidence: type.startsWith("decision.") ? "webauthn_proof_requires_verification" : "not_applicable",
      classification: type.startsWith("decision.") ? "user_decision" : type === "request.cancelled" ? "administrative_cancellation" : "system_event",
    };
    previousId = r.event_id;
    return transition;
  });
  return {
    contract: "bio-asa-aup-upl/1", projection: "derived_from_source_events",
    ...(timePolicy ? { temporal_policy: timePolicy, request_expires_at_utc: requestExpires,
      execution_expires_at_utc: executionExpires == null ? null : new Date(executionExpires).toISOString() } : {}),
    tenant_id: bundle.tenant_id, operation_id: bundle.case_id,
    entities: { operation: { id: bundle.case_id, kind: snapshot.input.kind },
      approver: { id: snapshot.input.approverUserId },
      content_version: { id: `sha256:${bundle.payload_hash}` }, policy: { id: snapshot.policy } },
    relations: [ { subject_id: bundle.case_id, predicate: "targets_version", target_id: `sha256:${bundle.payload_hash}` },
      { subject_id: bundle.case_id, predicate: "governed_by", target_id: snapshot.policy },
      { subject_id: bundle.case_id, predicate: "designates_approver", target_id: snapshot.input.approverUserId } ],
    final_state: state, transitions,
    limitations: ["Server-recorded actors and time; no independent witness.",
      "Sequence does not establish causality or prove screen contents.",
      "No independent Mirror integration or HotVault custody is asserted.",
      "Projection does not add a new authorization window or post-quantum protection."],
  };
}
