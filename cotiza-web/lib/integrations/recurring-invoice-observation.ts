import "server-only";
import { getBillingCancellation, getSatTracking, isDigestorFiscalEnabledForTenant } from "./digestor-fiscal";
import { effectiveInvoiceFiscalState, type InvoiceFiscalState } from "@/lib/domain/recurring-billing";
import { INVOICE_UUID_PATTERN } from "@/lib/domain/invoice-stamp";

export type RecurringInvoiceObservation = { fiscalState: InvoiceFiscalState; satCheckedAt: string | null; replacementUuid: string | null; detail: Record<string, unknown> };
/** Read existing fiscal observations only. Never consults SAT, stamps, cancels, registers a payment, or sends mail. */
export async function readRecurringInvoiceObservation(tenantId: string, draftId: string, uuid: string): Promise<RecurringInvoiceObservation> {
  const empty: RecurringInvoiceObservation = { fiscalState: "unavailable", satCheckedAt: null, replacementUuid: null, detail: { source: "digestor_saved_observations" } };
  if (!isDigestorFiscalEnabledForTenant(tenantId)) return { ...empty, detail: { ...empty.detail, reason: "fiscal_connection_disabled" } };
  const [cancellation, sat] = await Promise.allSettled([getBillingCancellation(draftId), getSatTracking(draftId, uuid)]);
  const c = cancellation.status === "fulfilled" ? cancellation.value : null;
  const s = sat.status === "fulfilled" ? sat.value : null;
  if ((c?.document_uuid && c.document_uuid.toLowerCase() !== uuid) || (s && s.document_uuid.toLowerCase() !== uuid)) return { ...empty, detail: { ...empty.detail, reason: "document_identity_mismatch" } };
  const replacementUuid = c?.replacement_uuid && INVOICE_UUID_PATTERN.test(c.replacement_uuid) ? c.replacement_uuid.toLowerCase() : null;
  const answer = s?.last_answer;
  const detail = { ...empty.detail, cancellationStatus: c?.status ?? "unavailable", satOutcome: s?.latest_attempt?.outcome ?? "unavailable", satAnswerId: answer?.id ?? null };
  if (c?.status === "cancelled" || answer?.response?.Estado === "Cancelado") return { fiscalState: "cancelled", satCheckedAt: answer?.checked_at ?? null, replacementUuid, detail };
  if (c && ["processing", "requested", "unknown"].includes(c.status)) return { fiscalState: "cancellation_pending", satCheckedAt: answer?.checked_at ?? null, replacementUuid, detail };
  if (!c || !s) return { ...empty, replacementUuid, detail };
  const current = answer?.outcome === "answered" && answer.response?.Estado === "Vigente" && s.latest_attempt?.id === answer.id;
  return { fiscalState: current ? effectiveInvoiceFiscalState("current", answer.checked_at) : "unverified", satCheckedAt: answer?.checked_at ?? null, replacementUuid, detail };
}
