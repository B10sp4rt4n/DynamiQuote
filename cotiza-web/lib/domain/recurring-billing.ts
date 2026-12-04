import { z } from "zod";
import { RecurringError, validDate, type RecurringTerms } from "./recurring-services";

export const invoiceFiscalStates = ["unverified", "current", "cancelled", "cancellation_pending", "unavailable"] as const;
export type InvoiceFiscalState = typeof invoiceFiscalStates[number];
export type RecurringInvoiceLink = {
  id: string; uuid: string; proposalId: string; number: string; issuedAt: string;
  subtotal: string; currency: string; linkedAt: string; replacesId: string | null;
  fiscalState: InvoiceFiscalState; checkedAt: string | null; satCheckedAt: string | null;
  replacementUuid: string | null; historyCount: number;
};
export type RecurringBillingPeriod = { start: string; end: string; prepareOn: string; termsRevision: number; subtotal: string; currency: string | null; invoice: RecurringInvoiceLink | null; priorInvoices?: {uuid:string;proposalId:string;linkedAt:string}[] };
export type RecurringInvoiceCandidate = { proposalId: string; uuid: string; number: string; issuedAt: string; subtotal: string; currency: string };
export type RecurringBillingWorkspace = { periods: RecurringBillingPeriod[]; nextUnlinkedStart: string | null; totalPeriods: number; totalLinked: number; candidates: RecurringInvoiceCandidate[]; candidatesTruncated: boolean };
const date = z.string().refine(validDate, "Fecha de periodo inválida");
export const recurringBillingActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("link"), expectedRevision: z.number().int().positive(), start: date, end: date,
    proposalId: z.string().min(1).max(200), expectedUuid: z.uuid(), replacesId: z.uuid().nullable(), evidence: z.string().trim().min(3).max(2000) }).strict(),
  z.object({ action: z.literal("refresh"), expectedRevision: z.number().int().positive(), linkId: z.uuid() }).strict(),
]);
export type RecurringBillingAction = z.infer<typeof recurringBillingActionSchema>;
function decimal(value: string, scale: number): bigint {
  if (!/^\d{1,16}(\.\d{1,8})?$/.test(value)) throw new RecurringError("Importe decimal inválido", 422);
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > scale) throw new RecurringError("Precisión de importe no admitida", 422);
  return BigInt(whole) * BigInt(10) ** BigInt(scale) + BigInt(fraction.padEnd(scale, "0"));
}
function cents(value: bigint, scale: number): bigint {
  const divisor = BigInt(10) ** BigInt(scale - 2);
  return (value + divisor / BigInt(2)) / divisor;
}
function formatted(value: bigint) { return `${value / BigInt(100)}.${String(value % BigInt(100)).padStart(2, "0")}`; }
export function recurringPeriodSubtotal(terms: Pick<RecurringTerms,'lines'>): string {
  if (!terms.lines.length || terms.lines.some(l => l.quantity === null || l.unitPrice === null)) throw new RecurringError("El periodo no tiene precios completos", 422);
  return formatted(cents(terms.lines.reduce((sum, l) => sum + decimal(l.quantity!, 4) * decimal(l.unitPrice!, 4), BigInt(0)), 8));
}
export function invoiceNetSubtotal(subtotal: string, discount: string): string {
  const net = decimal(subtotal, 6) - decimal(discount, 6);
  if (net < BigInt(0)) throw new RecurringError("Descuento de factura inválido", 422);
  return formatted(cents(net, 6));
}
/** A past positive answer is a dated observation, never a perpetual SAT certification. */
export function effectiveInvoiceFiscalState(state: InvoiceFiscalState, checkedAt: string | null, now = Date.now()): InvoiceFiscalState {
  if (state !== "current") return state;
  const age = now - Date.parse(checkedAt ?? "");
  return Number.isFinite(age) && age >= 0 && age <= 86_400_000 ? "current" : "unverified";
}
