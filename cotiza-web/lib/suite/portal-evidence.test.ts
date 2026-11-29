import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { evidenceHash, reconcilePortalOperations, validatePortalEvidence, type CurrentPortalProposal } from "./portal-evidence";
import { portalOperations } from "./portal-visibility";

const id = "11111111-2222-4333-8444-555555555555";
const uuid = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
function fixture() {
  const payload = { schema_version: "suite-trace/1", empresa_id: id,
    captured_at: "2026-11-28T00:00:00Z", source_scope: { cotiza_tenant_id: "tenant-a", digestor_company_id: "company-a", rfc: "TEST" },
    cases: [{ proposal_id: id, proposal_number: "PROP-TEST", client: "Cliente sintético", subject: "Prueba", opportunity_id: null,
      draft_id: "draft-a", invoice_uuid: uuid as string | null, digestor_uuid: uuid as string | null, total: "116.00", currency: "MXN", purpose: "Prueba",
      payment_method: "PPD", draft_status: "stamped", digestor_cancellation_status: null as string | null,
      cotiza_tenant_id: "tenant-a", digestor_company_id: "company-a", emitter_rfc: "TEST", events: [] }],
  };
  return { state: "ready", empresaId: id, rfc: "TEST", payload, payloadSha256: evidenceHash(payload),
    capturedAt: payload.captured_at, readAt: "2026-11-28T01:00:00Z", documents: [{ uuid, total: "116.00", currency: "MXN",
      status: "vigente", emitterRfc: "TEST", method: "PPD", hasXml: true, updatedAt: null, createdAt: null }],
    observations: [] as {uuid: string; status: string; checkedAt: string; source: string|null}[] };
}
function current(): CurrentPortalProposal[] {
  return [{ id, tenantId: "tenant-a", status: "approved", outcome: "won", draftId: "draft-a", uuid,
    subject: "Actual", number: "PROP-TEST", client: "Cliente", opportunityId: null }];
}
function validate(raw: ReturnType<typeof fixture>) { return validatePortalEvidence(raw, "tenant-a"); }

describe("portal evidence boundary", () => {
  it("verifies a UTF-8 canonical hash independently of key order", () => {
    expect(evidenceHash({ z: [1, "México"], a: "x" })).toBe(evidenceHash({ a: "x", z: [1, "México"] }));
    expect(validate(fixture()).payload.cases).toHaveLength(1);
  });
  it("rejects a changed payload even with valid field types", () => {
    const raw = fixture(); raw.payload.cases[0].total = "999.00";
    expect(() => validate(raw)).toThrow();
  });
  it.each(["empresa", "tenant", "rfc", "case-tenant", "case-company", "duplicate-case"])("rejects %s scope even with a recomputed hash", field => {
    const raw = fixture();
    if (field === "empresa") raw.payload.empresa_id = uuid;
    if (field === "tenant") raw.payload.source_scope.cotiza_tenant_id = "other";
    if (field === "rfc") raw.payload.source_scope.rfc = "OTHER";
    if (field === "case-tenant") raw.payload.cases[0].cotiza_tenant_id = "other";
    if (field === "case-company") raw.payload.cases[0].digestor_company_id = "other";
    if (field === "duplicate-case") raw.payload.cases.push({ ...raw.payload.cases[0] });
    raw.payloadSha256 = evidenceHash(raw.payload); expect(() => validate(raw)).toThrow();
  });
  it("rejects unrelated or duplicate document evidence", () => {
    const raw = fixture(); raw.documents[0].uuid = id; expect(() => validate(raw)).toThrow();
    const duplicate = fixture(); duplicate.documents.push({ ...duplicate.documents[0] }); expect(() => validate(duplicate)).toThrow();
  });
  it("rejects invalid freshness dates", () => {
    const raw = fixture(); raw.readAt = "invalid"; expect(() => validate(raw)).toThrow();
  });
});
describe("one operation across the suite", () => {
  it("uses current Cotiza text and statuses while preserving the exact fiscal references", () => {
    const [operation] = reconcilePortalOperations(validate(fixture()), current());
    expect(operation).toMatchObject({ id, subject: "Actual", uuid, draftId: "draft-a", hasXml: true, method: "PPD", issues: [] });
    expect(operation).not.toHaveProperty("paid");
  });
  it("does not return proposals missing from the current tenant scope", () => {
    expect(reconcilePortalOperations(validate(fixture()), [])).toEqual([]);
    const proposals = current(); proposals[0].tenantId = "other";
    expect(reconcilePortalOperations(validate(fixture()), proposals)).toEqual([]);
  });
  it("keeps cancellations visible even when only CIMA metadata carries them", () => {
    const raw = fixture(); raw.documents = []; raw.observations = [{ uuid, status: "cancelado", checkedAt: raw.readAt, source: "test" }];
    const [o] = reconcilePortalOperations(validate(raw), current());
    expect(o).toMatchObject({ cancelled: true, hasXml: false, stage: "Metadatos en CIMA" });
    expect(o.issues).toEqual([]);
  });
  it("flags stale Cotiza references and differing currencies separately", () => {
    const raw = fixture(); raw.documents[0].currency = "USD";
    const proposals = current(); proposals[0].draftId = "changed";
    expect(reconcilePortalOperations(validate(raw), proposals)[0].issues).toHaveLength(2);
  });
  it("archives the current discarded draft and preserves the historical cut", () => {
    const raw = fixture(); raw.payload.cases[0].invoice_uuid = null; raw.payload.cases[0].digestor_uuid = null;
    raw.payload.cases[0].draft_status = "ready_to_stamp"; raw.documents = [];
    raw.payloadSha256 = evidenceHash(raw.payload);
    const live = current(); live[0].uuid = null; live[0].outcome = "discarded"; live[0].subject = "Asunto actualizado";
    const rows = reconcilePortalOperations(validate(raw), live);
    expect(rows[0]).toMatchObject({ outcome: "discarded", subject: "Asunto actualizado", fiscalAttention: "none" });
    expect(portalOperations(rows, "activas")).toEqual([]);
    expect(portalOperations(rows, "historial")).toEqual(rows);
    expect(raw.payload.cases[0].draft_status).toBe("ready_to_stamp");
  });
  it("does not hide a discarded proposal that still has a fiscal document", () => {
    const live = current(); live[0].outcome = "discarded";
    const rows = reconcilePortalOperations(validate(fixture()), live);
    expect(rows[0].fiscalAttention).toBe("document");
    expect(portalOperations(rows, "activas")).toHaveLength(1);
    expect(rows[0]).not.toHaveProperty("paid");
  });
  it("does not turn a replaced unissued draft into an active fiscal obligation", () => {
    const raw = fixture(); raw.payload.cases[0].invoice_uuid = null; raw.payload.cases[0].digestor_uuid = null;
    raw.payload.cases[0].draft_status = "ready_to_stamp"; raw.documents = []; raw.payloadSha256 = evidenceHash(raw.payload);
    const live = current(); live[0].uuid = null; live[0].draftId = "updated-draft"; live[0].outcome = "discarded";
    const rows = reconcilePortalOperations(validate(raw), live);
    expect(rows[0].issues).toHaveLength(1);
    expect(rows[0].fiscalAttention).toBe("none");
    expect(portalOperations(rows, "activas")).toEqual([]);
  });
  it.each(["processing", "unknown", "requested", "stamped"])("retains an unissued discarded draft with fiscal state %s for review", state => {
    const raw = fixture(); raw.payload.cases[0].invoice_uuid = null; raw.payload.cases[0].digestor_uuid = null;
    raw.payload.cases[0].draft_status = state; raw.documents = []; raw.payloadSha256 = evidenceHash(raw.payload);
    const live = current(); live[0].uuid = null; live[0].outcome = "discarded";
    const rows = reconcilePortalOperations(validate(raw), live);
    expect(rows[0].fiscalAttention).toBe("review");
    expect(portalOperations(rows, "activas")).toHaveLength(1);
  });
  const sharedCases = JSON.parse(readFileSync(new URL("../../../tests/fixtures/cdc_criteria_cases.json", import.meta.url), "utf8")).cases as {
    id: string; values: (string | null)[]; cancelled: boolean; review: boolean;
  }[];
  it.each(sharedCases)("applies shared criteria in the portal: $id", test => {
    const raw = fixture();
    const [digestor, document, metadata] = test.values;
    raw.payload.cases[0].digestor_cancellation_status = digestor;
    if (document === null) raw.documents = [];
    else raw.documents[0].status = document;
    raw.observations = metadata === null ? [] : [{ uuid, status: metadata, checkedAt: raw.readAt, source: "synthetic" }];
    raw.payloadSha256 = evidenceHash(raw.payload);
    const [operation] = reconcilePortalOperations(validate(raw), current());
    expect(operation.cancelled).toBe(test.cancelled);
    expect(operation.issues.some(issue => issue.includes("observaciones fiscales"))).toBe(test.review);
    expect(operation).not.toHaveProperty("paid");
  });
  it("compares decimal totals with one-cent tolerance without floating-point drift", () => {
    const raw = fixture(); raw.documents[0].total = "116.01";
    expect(reconcilePortalOperations(validate(raw), current())[0].issues).toEqual([]);
    raw.documents[0].total = "116.02";
    expect(reconcilePortalOperations(validate(raw), current())[0].issues).toHaveLength(1);
  });
});
