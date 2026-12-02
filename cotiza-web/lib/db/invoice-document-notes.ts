import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "./prisma";
import { createProposalInvoiceSchema } from "@/lib/validations/proposal-invoice";
import { invoicePaymentNote } from "@/lib/domain/invoice-payment-note";

// Historical printing reads the immutable preparation, without requiring a
// current exchange rate, catalog revision or the original actor's session.
export async function getInvoiceDocumentNotes(scope: { tenantId: string; proposalId: string; draftId: string; currency: string }) {
  const type = "invoice_preparation_saved";
  const rows = await prisma.proposal_audit_events.findMany({
    where: { tenant_id: scope.tenantId, proposal_id: scope.proposalId, event_type: type,
      payload: { contains: JSON.stringify({ draftId: scope.draftId }).slice(1, -1) } },
    orderBy: [{ created_at: "desc" }, { event_id: "desc" }], take: 1,
    select: { payload: true, event_hash: true, event_id: true },
  });
  const row = rows[0];
  if (!row) return null; // Older invoices may not have a saved preparation.
  const invalid = () => new Error("No se pudieron verificar las observaciones guardadas de esta factura");
  if (!row.payload || createHash("sha256").update(row.payload).digest("hex") !== row.event_hash
    || row.event_id !== `ipr_${row.event_hash}`) throw invalid();
  let saved;
  try { saved = JSON.parse(row.payload); } catch { throw invalid(); }
  if (saved.version !== 1 || saved.type !== type || saved.tenantId !== scope.tenantId
    || saved.proposalId !== scope.proposalId || saved.draftId !== scope.draftId) throw invalid();
  const checked = z.object({ notes: createProposalInvoiceSchema.shape.notes,
    paymentNoteCurrency: createProposalInvoiceSchema.shape.paymentNoteCurrency }).safeParse(saved.input);
  if (!checked.success) throw invalid();
  if (saved.documentNotes !== undefined) {
    if (typeof saved.documentNotes !== "string" || saved.documentNotes.length > 2000) throw invalid();
    return saved.documentNotes.trim() || null;
  }
  const paymentNote = invoicePaymentNote(scope.currency, checked.data.paymentNoteCurrency);
  if (checked.data.paymentNoteCurrency && !paymentNote) throw invalid();
  return [paymentNote, checked.data.notes].filter(Boolean).join("\n\n") || null;
}
