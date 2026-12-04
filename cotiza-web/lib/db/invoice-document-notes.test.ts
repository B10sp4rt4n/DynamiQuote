import { createHash } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("./prisma", () => ({ prisma: { proposal_audit_events: { findMany: m.findMany } } }));
import { getInvoiceDocumentNotes } from "./invoice-document-notes";
const scope = { tenantId: "tenant-a", proposalId: "p1", draftId: "d1", currency: "USD" };
function record(changes = {}) {
  const payload = JSON.stringify({ version: 1, type: "invoice_preparation_saved", ...scope, actorUserId: "old-actor",
    input: { notes: "Referencia comercial", paymentNoteCurrency: "MXN", exchangeRateDate: "2020-01-01" }, ...changes });
  const event_hash = createHash("sha256").update(payload).digest("hex");
  return { payload, event_hash, event_id: `ipr_${event_hash}` };
}
beforeEach(() => { vi.resetAllMocks(); m.findMany.mockResolvedValue([record()]); });
it("prints the original note for an old invoice without current rate, catalog or original user checks", async () => {
  expect(await getInvoiceDocumentNotes(scope)).toBe("Importes en USD, pagaderos en pesos mexicanos al tipo de cambio del día del depósito.\n\nReferencia comercial");
  expect(m.findMany.mock.calls[0][0].where).toMatchObject({ tenant_id: "tenant-a", proposal_id: "p1", event_type: "invoice_preparation_saved" });
});
it.each([{ tenantId: "other" }, { proposalId: "other" }, { draftId: "other" }, { version: 2 }])("rejects a receipt from another scope: %j", async changes => {
  m.findMany.mockResolvedValue([record(changes)]);
  await expect(getInvoiceDocumentNotes(scope)).rejects.toThrow("verificar las observaciones");
});
it("rejects damaged content rather than silently dropping notes", async () => {
  m.findMany.mockResolvedValue([{ ...record(), payload: "tampered" }]);
  await expect(getInvoiceDocumentNotes(scope)).rejects.toThrow("verificar las observaciones");
});
it("supports absent notes and legacy manual-only notes", async () => {
  m.findMany.mockResolvedValueOnce([]);
  expect(await getInvoiceDocumentNotes(scope)).toBeNull();
  m.findMany.mockResolvedValueOnce([record({ input: { notes: "Condición anterior" } })]);
  expect(await getInvoiceDocumentNotes(scope)).toBe("Condición anterior");
  m.findMany.mockResolvedValueOnce([record({ input: {} })]);
  expect(await getInvoiceDocumentNotes(scope)).toBeNull();
});
it("preserves the exact text sent when the draft was prepared instead of rebuilding historical wording", async () => {
  m.findMany.mockResolvedValue([record({ documentNotes: "Texto exacto guardado al preparar esta factura" })]);
  expect(await getInvoiceDocumentNotes(scope)).toBe("Texto exacto guardado al preparar esta factura");
});
it("rejects a payment note inconsistent with the actual invoice currency", async () => {
  m.findMany.mockResolvedValue([record({ input: { paymentNoteCurrency: "USD" } })]);
  await expect(getInvoiceDocumentNotes({ ...scope, currency: "MXN" })).rejects.toThrow("verificar las observaciones");
});
