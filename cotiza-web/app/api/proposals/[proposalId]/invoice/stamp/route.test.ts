import { INVOICE_UUID, INVOICE_BASE64 } from "@/tests/fixtures/synthetic-invoice";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mexicoDate } from '@/lib/domain/exchange-rate';
import { DigestorHttpError } from '@/lib/integrations/digestor-error';

const mocks = vi.hoisted(() => ({
  rateCurrent: vi.fn(),
  proposal: vi.fn(),
  draft: vi.fn(),
  binding: vi.fn(),
  visible: vi.fn(),
  getCurrentTenantContext: vi.fn(),
  enabled: vi.fn(),
  getInvoice: vi.fn(),
  claim: vi.fn(),
  stamp: vi.fn(),
  markStamped: vi.fn(),
  markRejected: vi.fn(),
  release: vi.fn(),
}));
vi.mock('@/lib/db/invoice-preparations', () => ({ invoiceExchangeRateIsCurrent: mocks.rateCurrent }));
vi.mock('@/lib/integrations/commercial-origin-binding', () => ({ confirmSavedCommercialOrigin: mocks.binding }));

vi.mock("@/lib/auth/tenant-context", () => ({
  getCurrentTenantContext: mocks.getCurrentTenantContext,
}));
vi.mock("@/lib/integrations/digestor-fiscal", () => ({
  isDigestorFiscalEnabledForTenant: mocks.enabled,
  stampBillingDraft: mocks.stamp,
  getBillingDraft: mocks.draft,
}));
vi.mock("@/lib/db/proposal-invoices", () => ({
  getProposalInvoiceStatusByTenant: mocks.getInvoice,
  claimProposalInvoiceStampByTenant: mocks.claim,
  markProposalInvoiceStampedByTenant: mocks.markStamped,
  markProposalInvoiceRejectedByTenant: mocks.markRejected,
  releaseProposalInvoiceStampByTenant: mocks.release,
}));

vi.mock("@/lib/db/proposals", () => ({ isProposalVisibleToViewer: mocks.visible, getProposalWorkflowByTenant:mocks.proposal }));

import { POST } from "./route";

const ctx = { params: Promise.resolve({ proposalId: "p1" }) };
const req = () => new Request("http://localhost/api/proposals/p1/invoice/stamp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expectedDraftId: "d1", confirm: true }) });

describe("timbrado: nunca emitir dos veces", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.visible.mockResolvedValue(true);
    mocks.getCurrentTenantContext.mockResolvedValue({ id: "t1", userId: "seller-1", userRole: "user", isSuperAdmin: false });
    mocks.enabled.mockReturnValue(true);
    mocks.rateCurrent.mockResolvedValue(true);
    mocks.proposal.mockResolvedValue({items:[{itemNumber:1,sku:'TEST PART 01',description:'Licencia',quantity:2,priceUnit:80}]});
    mocks.draft.mockResolvedValue({items:[{sku:'TEST PART 01',description:'Licencia',quantity:2,unitPrice:80}]});
    mocks.getInvoice.mockResolvedValue({ draftId: "d1", status: "draft", outcome: "won" });
    mocks.claim.mockResolvedValue(true);
    mocks.markStamped.mockResolvedValue(true);
    mocks.markRejected.mockResolvedValue(true);
    mocks.release.mockResolvedValue(true);
    mocks.binding.mockResolvedValue({ state: 'confirmed' });
  });

  it('retries the saved linkage before claiming or calling the PAC', async () => {
    mocks.binding.mockRejectedValueOnce(new Error('lost confirmation response'));
    expect((await POST(req(), ctx)).status).toBe(503);
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.stamp).not.toHaveBeenCalled();
    mocks.stamp.mockResolvedValue({ ok: true, uuid: INVOICE_UUID, xmlBase64: INVOICE_BASE64 });
    expect((await POST(req(), ctx)).status).toBe(200);
    expect(mocks.binding).toHaveBeenCalledTimes(2);
    expect(mocks.stamp).toHaveBeenCalledTimes(1);
    expect(mocks.stamp).toHaveBeenCalledWith('d1', mexicoDate(mocks.rateCurrent.mock.calls.at(-1)![3]));
    expect(mocks.binding.mock.invocationCallOrder[1]).toBeLessThan(mocks.claim.mock.invocationCallOrder[0]);
  });

  it('releases only a verified local issue-date rejection and leaves other errors protected', async () => {
    mocks.stamp.mockRejectedValueOnce(new DigestorHttpError('fecha cambió', 422, 'LOCAL_ISSUE_DATE_CHANGED'));
    expect((await POST(req(), ctx)).status).toBe(409);
    expect(mocks.release).toHaveBeenCalledWith('t1', 'p1', 'd1');
    mocks.release.mockClear();
    mocks.stamp.mockRejectedValueOnce(new DigestorHttpError('resultado incierto', 422, 'OTHER'));
    expect((await POST(req(), ctx)).status).toBe(502);
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("bloquea otro timbrado si la propuesta ya esta timbrada", async () => {
    mocks.getInvoice.mockResolvedValue({ draftId: "d1", status: "stamped" });
    expect((await POST(req(), ctx)).status).toBe(409);
    expect(mocks.stamp).not.toHaveBeenCalled();
  });

  it("bloquea reintento si el estado previo es incierto", async () => {
    mocks.getInvoice.mockResolvedValue({ draftId: "d1", status: "stamping" });
    expect((await POST(req(), ctx)).status).toBe(409);
    expect(mocks.stamp).not.toHaveBeenCalled();
  });

  it("si pierde la reserva atomica, nunca llama al PAC", async () => {
    mocks.claim.mockResolvedValue(false);
    expect((await POST(req(), ctx)).status).toBe(409);
    expect(mocks.stamp).not.toHaveBeenCalled();
  });

  it.each([undefined,[],[{sku:null,description:'Licencia',quantity:2,unitPrice:80}],[{sku:'ITEM-1',description:'Licencia',quantity:2,unitPrice:80}],[{sku:'81112501',description:'Licencia',quantity:2,unitPrice:80}],[{sku:'TEST PART 01',description:'Otra partida',quantity:2,unitPrice:80}]])('bloquea la emisión si el borrador no conserva el número de parte: %j',async items=>{
    mocks.draft.mockResolvedValue({items});
    expect((await POST(req(),ctx)).status).toBe(409);
    expect(mocks.claim).not.toHaveBeenCalled();expect(mocks.stamp).not.toHaveBeenCalled();
  });
  it('conserva números de parte con espacios y admite el orden de almacenamiento de Digestor',async()=>{
    mocks.proposal.mockResolvedValue({items:[{itemNumber:1,sku:'NP UNO',description:'Licencia A',quantity:2,priceUnit:80},{itemNumber:2,sku:'NP_DOS',description:'Licencia B',quantity:3,priceUnit:40}]});
    mocks.draft.mockResolvedValue({items:[{sku:'NP_DOS',description:'Licencia B',quantity:3,unitPrice:40},{sku:'NP UNO',description:'Licencia A',quantity:2,unitPrice:80}]});
    mocks.stamp.mockResolvedValue({ok:true,uuid:INVOICE_UUID,xmlBase64:INVOICE_BASE64});
    expect((await POST(req(),ctx)).status).toBe(200);
    expect(mocks.draft).toHaveBeenCalledWith('d1');
    expect(mocks.draft.mock.invocationCallOrder[0]).toBeLessThan(mocks.claim.mock.invocationCallOrder[0]);
  });
  it('no reserva ni emite si no puede consultar los números de parte',async()=>{
    mocks.draft.mockRejectedValue(new Error('remote unavailable'));
    expect((await POST(req(),ctx)).status).toBe(503);
    expect(mocks.claim).not.toHaveBeenCalled();expect(mocks.stamp).not.toHaveBeenCalled();
  });

  it('requires a new issue-day rate before claiming or calling the PAC', async () => {
    mocks.rateCurrent.mockResolvedValue(false);
    expect((await POST(req(), ctx)).status).toBe(409);
    expect(mocks.claim).not.toHaveBeenCalled(); expect(mocks.stamp).not.toHaveBeenCalled();
  });

  it.each([null, "lost", "discarded"])("no emite una prefactura anterior si el desenlace actual es %s", async outcome => {
    mocks.getInvoice.mockResolvedValue({ draftId: "d1", status: "draft", outcome });
    expect((await POST(req(), ctx)).status).toBe(422);
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.stamp).not.toHaveBeenCalled();
  });

  it("persiste UUID/XML cuando PAC confirma éxito", async () => {
    mocks.stamp.mockResolvedValue({ ok: true, uuid: INVOICE_UUID, xmlBase64: INVOICE_BASE64 });
    expect((await POST(req(), ctx)).status).toBe(200);
    expect(mocks.markStamped).toHaveBeenCalledWith("t1", "p1", "d1", INVOICE_UUID, INVOICE_BASE64);
    expect(mocks.markRejected).not.toHaveBeenCalled();
  });

  it("mantiene bloqueado el timbrado ante timeout incierto", async () => {
    mocks.stamp.mockRejectedValue(new Error("timeout"));
    expect((await POST(req(), ctx)).status).toBe(502);
    expect(mocks.markRejected).not.toHaveBeenCalled();
    expect(mocks.markStamped).not.toHaveBeenCalled();
  });

  it("permite corregir solo ante rechazo explícito del PAC", async () => {
    mocks.stamp.mockResolvedValue({ ok: false, draft: { stampStatus: "rejected" }, rejectionMessage: "RFC invalido" });
    expect((await POST(req(), ctx)).status).toBe(422);
    expect(mocks.markRejected).toHaveBeenCalledWith("t1", "p1", "d1");
  });

  it("no marca timbrado si falta el XML o UUID", async () => {
    mocks.stamp.mockResolvedValue({ ok: true, uuid: null, xmlBase64: null });
    expect((await POST(req(), ctx)).status).toBe(502);
    expect(mocks.markStamped).not.toHaveBeenCalled();
    expect(mocks.markRejected).not.toHaveBeenCalled();
  });

  it("no declara liberada una reserva si el rechazo pierde la comparación de estado", async () => {
    mocks.stamp.mockResolvedValue({ ok: false, draft: { stampStatus: "rejected" }, rejectionMessage: "simulated rejection" });
    mocks.markRejected.mockResolvedValue(false);
    expect((await POST(req(), ctx)).status).toBe(409);
    expect(mocks.markStamped).not.toHaveBeenCalled();
  });

  it("no permite timbrar sin tenant", async () => {
    mocks.getCurrentTenantContext.mockResolvedValue(null);
    expect((await POST(req(), ctx)).status).toBe(401);
    expect(mocks.stamp).not.toHaveBeenCalled();
  });

  it.each([{}, { expectedDraftId: "d1", confirm: false }, { expectedDraftId: "d1", confirm: true, extra: true }])("requiere confirmación exacta: %j", async body => {
    const request = new Request("http://localhost/test", { method: "POST", body: JSON.stringify(body) });
    expect((await POST(request, ctx)).status).toBe(422);
    expect(mocks.claim).not.toHaveBeenCalled();
  });
  it("una pestaña obsoleta no reserva el borrador nuevo", async () => {
    mocks.getInvoice.mockResolvedValue({ draftId: "d2", status: "draft" });
    expect((await POST(req(), ctx)).status).toBe(409);
    expect(mocks.claim).not.toHaveBeenCalled();
  });
  it.each([
    { ok: false, draft: { stampStatus: "unknown" } },
    { ok: false, draft: { stampStatus: "rejected" }, xmlBase64: INVOICE_BASE64 },
    { ok: true, uuid: "22222222-2222-4333-8444-555555555555", xmlBase64: INVOICE_BASE64 },
    { ok: true, uuid: INVOICE_UUID, xmlBase64: "eG1s" },
  ])("mantiene la reserva ante evidencia contradictoria: %j", async result => {
    mocks.stamp.mockResolvedValue(result);
    expect((await POST(req(), ctx)).status).toBe(502);
    expect(mocks.markStamped).not.toHaveBeenCalled();
    expect(mocks.markRejected).not.toHaveBeenCalled();
  });
});
