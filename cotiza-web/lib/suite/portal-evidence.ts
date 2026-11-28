import { createHash } from "node:crypto";
import { z } from "zod";
import type { PortalOperation } from "./portal-types";
import { reconcileFiscalObservations } from "./criteria";

const nullableText = z.string().nullable();
const money = z.string().regex(/^-?\d+(\.\d{1,6})?$/);
const evidenceCase = z.object({
  proposal_id: z.string().uuid(), proposal_number: z.string(), client: z.string(),
  subject: z.string(), opportunity_id: nullableText, draft_id: nullableText,
  invoice_uuid: z.string().uuid().nullable(), digestor_uuid: z.string().uuid().nullable(),
  total: money, currency: z.string(), purpose: z.string(), payment_method: nullableText,
  draft_status: z.string(), digestor_cancellation_status: nullableText,
  cotiza_tenant_id: z.string(), digestor_company_id: z.string(), emitter_rfc: z.string(),
  events: z.array(z.object({ time: z.string(), event: z.string(), system: z.string() })).max(100),
});
const envelope = z.object({
  state: z.literal("ready"), empresaId: z.string().uuid(), rfc: z.string(),
  payload: z.object({ schema_version: z.literal("suite-trace/1"), empresa_id: z.string().uuid(),
    source_scope: z.object({ cotiza_tenant_id: z.string(), digestor_company_id: z.string(), rfc: z.string() }),
    captured_at: z.string(), cases: z.array(evidenceCase).max(50),
  }),
  payloadSha256: z.string().regex(/^[a-f0-9]{64}$/), capturedAt: z.string(), readAt: z.string(),
  documents: z.array(z.object({ uuid: z.string().uuid(), total: money, currency: nullableText,
    status: nullableText, emitterRfc: nullableText, method: nullableText, hasXml: z.boolean(),
    updatedAt: nullableText, createdAt: nullableText })).max(50),
  observations: z.array(z.object({ uuid: z.string().uuid(), status: z.string(),
    checkedAt: z.string(), source: nullableText })).max(50),
});

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function evidenceHash(value: unknown) {
  return createHash("sha256").update(canonical(value), "utf8").digest("hex");
}

export function validatePortalEvidence(raw: unknown, expectedTenant: string) {
  const result = envelope.parse(raw);
  const rawPayload = (raw as { payload: unknown }).payload;
  if (evidenceHash(rawPayload) !== result.payloadSha256 ||
    result.payload.empresa_id !== result.empresaId ||
    result.payload.source_scope.cotiza_tenant_id !== expectedTenant ||
    result.payload.source_scope.rfc !== result.rfc ||
    Date.parse(result.capturedAt) !== Date.parse(result.payload.captured_at) ||
    !Number.isFinite(Date.parse(result.readAt))) throw new Error("Invalid portal evidence");
  const ids = new Set<string>(); const drafts = new Set<string>(); const uuids = new Set<string>();
  for (const c of result.payload.cases) {
    if (c.cotiza_tenant_id !== expectedTenant || c.emitter_rfc !== result.rfc ||
      c.digestor_company_id !== result.payload.source_scope.digestor_company_id ||
      ids.has(c.proposal_id) || (c.draft_id && drafts.has(c.draft_id)) ||
      (c.invoice_uuid && uuids.has(c.invoice_uuid.toLowerCase()))) throw new Error("Invalid portal case scope");
    ids.add(c.proposal_id); if (c.draft_id) drafts.add(c.draft_id);
    if (c.invoice_uuid) uuids.add(c.invoice_uuid.toLowerCase());
  }
  for (const list of [result.documents, result.observations]) {
    const seen = new Set<string>();
    for (const row of list) {
      const id = row.uuid.toLowerCase();
      if (!uuids.has(id) || seen.has(id)) throw new Error("Unexpected portal document");
      seen.add(id);
    }
  }
  return result;
}

export type CurrentPortalProposal = {
  id: string; tenantId: string; status: string; outcome: string | null;
  draftId: string | null; uuid: string | null; subject: string | null;
  number: string | null; client: string | null; opportunityId: string | null;
};
function micros(value: string) {
  const [whole, decimals = ""] = value.replace("-", "").split(".");
  return BigInt(value.startsWith("-") ? -1 : 1) * BigInt(whole + decimals.padEnd(6, "0"));
}

export function reconcilePortalOperations(evidence: ReturnType<typeof validatePortalEvidence>, current: CurrentPortalProposal[]) {
  const proposals = new Map(current.map(p => [p.id, p]));
  const docs = new Map(evidence.documents.map(d => [d.uuid.toLowerCase(), d]));
  const statuses = new Map(evidence.observations.map(d => [d.uuid.toLowerCase(), d]));
  const operations: PortalOperation[] = [];
  for (const c of evidence.payload.cases) {
    const live = proposals.get(c.proposal_id);
    if (!live || live.tenantId !== c.cotiza_tenant_id) continue;
    const doc = c.invoice_uuid ? docs.get(c.invoice_uuid.toLowerCase()) : undefined;
    const status = c.invoice_uuid ? statuses.get(c.invoice_uuid.toLowerCase()) : undefined;
    const issues: string[] = [];
    if ((live.uuid?.toLowerCase() ?? null) !== (c.invoice_uuid?.toLowerCase() ?? null) || live.draftId !== c.draft_id)
      issues.push("Las referencias fiscales de Cotiza cambiaron después del corte.");
    if ((c.digestor_uuid?.toLowerCase() ?? null) !== (c.invoice_uuid?.toLowerCase() ?? null))
      issues.push("El UUID de Digestor difiere de la referencia de Cotiza.");
    if (doc && doc.emitterRfc !== c.emitter_rfc) issues.push("El RFC emisor de CIMA no coincide.");
    if (doc && doc.currency !== c.currency) issues.push("La moneda de CIMA no coincide con el corte fiscal.");
    if (doc && (micros(doc.total) - micros(c.total) > BigInt(10000) || micros(c.total) - micros(doc.total) > BigInt(10000)))
      issues.push("El total de CIMA difiere del corte fiscal.");
    const fiscal = reconcileFiscalObservations(c.digestor_cancellation_status, doc?.status, status?.status);
    if (fiscal.review)
      issues.push("Las observaciones fiscales difieren entre fuentes; revisar sus fechas.");
    const fiscalActPending = [c.draft_status, c.digestor_cancellation_status].some(value =>
      ["processing", "requested", "unknown"].includes(value?.trim().toLowerCase() ?? ""));
    const missingStampedReference = c.draft_status.trim().toLowerCase() === "stamped" && !c.invoice_uuid;
    const hasFiscalReference = Boolean(c.invoice_uuid || c.digestor_uuid || live.uuid || doc || status);
    const fiscalAttention = (hasFiscalReference && issues.length) || fiscalActPending || missingStampedReference ? "review"
      : c.invoice_uuid && !fiscal.cancelled ? "document" : "none";
    operations.push({ id: live.id, number: live.number ?? c.proposal_number, client: live.client ?? c.client,
      subject: live.subject ?? c.subject, opportunityId: live.opportunityId, draftId: c.draft_id,
      uuid: c.invoice_uuid, total: c.total, currency: c.currency, purpose: c.purpose, method: c.payment_method,
      commercialStatus: live.status, outcome: live.outcome,
      fiscalStatus: fiscal.cancelled ? fiscal.label : c.invoice_uuid ? "Timbrado en el corte" : "Borrador fiscal",
      fiscalAttention,
      stage: doc?.hasXml ? "XML en CIMA" : status ? "Metadatos en CIMA" : c.invoice_uuid ? "CFDI en el corte" : "Borrador en Digestor",
      cancelled: fiscal.cancelled, hasXml: doc?.hasXml ?? false, cimaTotal: doc?.total ?? null,
      cimaCurrency: doc?.currency ?? null, cimaStatus: status?.status ?? doc?.status ?? null,
      statusCheckedAt: status?.checkedAt ?? null, issues, events: c.events,
    });
  }
  return operations;
}
