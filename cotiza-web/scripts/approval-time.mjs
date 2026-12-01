// Policy is included in the content hash signed by WebAuthn. No trusted clock
// is implied: enforcement uses the application server's clock.
export const APPROVAL_TIME_POLICY = Object.freeze({ version: "bio-asa-time/1",
  request_ms: 300_000, challenge_ms: 120_000, execution_ms: 20_000 });

export function approvalTimePolicy(snapshot) {
  if (snapshot.temporalPolicy === undefined) return null; // Historical semantics.
  const policy = snapshot.temporalPolicy;
  if (!policy || Object.keys(policy).length !== Object.keys(APPROVAL_TIME_POLICY).length
    || Object.entries(APPROVAL_TIME_POLICY).some(([key, value]) => policy[key] !== value)) {
    throw Error("Unsupported approval temporal policy");
  }
  return APPROVAL_TIME_POLICY;
}

export function executionDeadline(snapshot, requestExpiresAt, decidedAt) {
  const policy = approvalTimePolicy(snapshot);
  const request = new Date(requestExpiresAt).getTime();
  if (!Number.isFinite(request)) throw Error("Invalid request expiry");
  if (!policy || decidedAt == null) return new Date(request);
  const decision = new Date(decidedAt).getTime();
  if (!Number.isFinite(decision)) throw Error("Invalid decision time");
  return new Date(Math.min(request, decision + policy.execution_ms));
}
