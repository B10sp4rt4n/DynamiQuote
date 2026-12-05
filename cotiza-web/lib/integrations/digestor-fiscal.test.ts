import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// digestor-fiscal.ts usa "server-only" -- mock para tests sin runtime de Next.js.
vi.mock("server-only", () => ({}));

describe('folio estimado de la prefactura administrada',()=>{
 const originalFetch=global.fetch;
 afterEach(()=>{clearConfigEnv();global.fetch=originalFetch;vi.restoreAllMocks();});
 it('reads AF-120 and prints it in the PDF when Digestor returns the internal draft ID as its unassigned folio',async()=>{
  vi.resetModules();setConfigEnv();
  const id='11111111-2222-4333-8444-555555555555';
  // Digestor stores creation timestamps as naive UTC. This crosses midnight in
  // UTC while it is still 4 December in Mexico City.
  const raw={id,folio:id,numbering_managed:true,display_folio:'Por asignar al timbrar',created_at:'2026-12-05T01:49:13.000000',
   prepared_at_local:'2026-12-04T19:49:13',place_of_issue_timezone:'America/Mexico_City',place_of_issue:'01000',
   missing_fields:[],ready_to_stamp:true,stamp_status:'not_sent',status:'ready_to_stamp',subtotal:100,taxes:16,total:116};
  const numbering={available:true,year:2030,policy:{prefix:'AF',include_year:false,reset_annually:false,digits:3,next_number:120,revision:4,series:'AF',year:2030,examples:['AF-120','AF-121','AF-122']}};
  const fetchMock=vi.fn().mockResolvedValueOnce(jsonResponse({access_token:'fixture-token',expires_in:3600}))
   .mockResolvedValueOnce(jsonResponse(raw)).mockResolvedValueOnce(jsonResponse(numbering));
  global.fetch=fetchMock as unknown as typeof fetch;
  const {getBillingDraft,getInvoiceNumbering}=await import('./digestor-fiscal');
  const remote=await getBillingDraft(id);expect(remote.folio).toBeNull();
  expect(remote.createdAt).toBe('2026-12-05T01:49:13.000000Z');
  expect(remote.preparedAtLocal).toBe('2026-12-04T19:49:13');
  expect(remote.placeOfIssueTimezone).toBe('America/Mexico_City');
  expect(remote.placeOfIssue).toBe('01000');
  const next=remote.numberingManaged&&!remote.folio?await getInvoiceNumbering():null;
  global.fetch=originalFetch; // PDF layout loads its bundled WASM, outside the HTTP fixture.
  const {recurringPrefacturaDocument}=await import('@/lib/pdf/recurring-prefactura');
  const {CfdiDocument}=await import('@/lib/pdf/cfdi-document');
  const {renderToBuffer}=await import('@react-pdf/renderer');const {extractText}=await import('unpdf');
  const {recurringInvoiceRecordSchema}=await import('@/lib/domain/recurring-invoice');
  const record=recurringInvoiceRecordSchema.parse({schemaVersion:1,start:'2030-12-01',end:'2031-01-01',revision:2,preparationRevision:1,
   sourceFingerprint:'a'.repeat(64),catalogVersion:'b'.repeat(64),status:'draft',draftId:id,uuid:null,xmlBase64:null,exchangeRateDate:null,
   missingFields:[],readyToStamp:true,updatedAt:'2030-12-04T18:00:00Z',updatedBy:'synthetic',totals:{subtotal:100,taxes:16,total:116},
   input:{currency:'MXN',customerName:'Receptor sintético',customerRfc:'BBB010101BBB',customerRegimen:'601',customerZip:'01000',customerUseCfdi:'G03',
    emitterName:'Emisor sintético',emitterRfc:'AAA010101AAA',emitterRegimen:'601',placeOfIssue:'01000',paymentMethod:'PPD',paymentForm:'99',notes:'Servicio diciembre 2030.',
    items:[{sku:'SERVICIO',description:'Servicio mensual',quantity:1,unitPrice:100,satProductCode:'81112501',unitCode:'E48',taxRate:.16}]}});
  const props=recurringPrefacturaDocument(record,remote,next);expect(props.estimatedFolio).toBe('AF-120');expect(props.cfdi.folio).toBeNull();
  const pdf=await extractText(new Uint8Array(await renderToBuffer(CfdiDocument(props))),{mergePages:true});
  expect(String(pdf.text)).toContain('PRÓXIMO FOLIO ESTIMADO');expect(String(pdf.text)).toContain('AF-120');expect(String(pdf.text)).not.toContain(id);
  expect(String(pdf.text)).toMatch(/04\/12\/2026,?\s+19:49:13/);
  expect(fetchMock.mock.calls.slice(1).map(([url,init])=>[url,init.method])).toEqual([
   [`https://digestor.test/v1/billing/drafts/${id}`,'GET'],['https://digestor.test/v1/billing/invoice-numbering','GET']]);
  expect(raw.folio).toBe(id);expect(numbering.policy.next_number).toBe(120);
 });
 it.each([
  {created:'2026-12-05T01:49:13',expected:'2026-12-05T01:49:13Z'},
  {created:'2026-12-05T01:49:13.123456',expected:'2026-12-05T01:49:13.123456Z'},
  {created:'2026-12-05T01:49:13Z',expected:'2026-12-05T01:49:13Z'},
  {created:'2026-12-04T19:49:13-06:00',expected:'2026-12-04T19:49:13-06:00'},
  {created:null,expected:null},
 ])('normaliza únicamente la fecha de creación sin zona de Digestor: %j',async({created,expected})=>{
  vi.resetModules();setConfigEnv();global.fetch=vi.fn().mockResolvedValueOnce(jsonResponse({access_token:'fixture-token',expires_in:3600}))
   .mockResolvedValueOnce(jsonResponse({id:'synthetic-id',created_at:created,missing_fields:[],ready_to_stamp:true,
    stamp_status:'not_sent',status:'ready_to_stamp',subtotal:100,taxes:16,total:116})) as unknown as typeof fetch;
  const {getBillingDraft}=await import('./digestor-fiscal');
  expect((await getBillingDraft('synthetic-id')).createdAt).toBe(expected);
 });
 it('describes an unresolved issuer time zone in plain language',async()=>{
  vi.resetModules();setConfigEnv();global.fetch=vi.fn().mockResolvedValueOnce(jsonResponse({access_token:'fixture-token',expires_in:3600}))
   .mockResolvedValueOnce(jsonResponse({id:'synthetic-id',missing_fields:['place_of_issue_timezone'],ready_to_stamp:false,
    stamp_status:'not_sent',status:'ready_to_stamp',subtotal:100,taxes:16,total:116})) as unknown as typeof fetch;
  const {getBillingDraft}=await import('./digestor-fiscal');
  const remote=await getBillingDraft('synthetic-id');
  expect(remote.readyToStamp).toBe(false);
  expect(remote.missingFields).toEqual(['zona horaria del código postal de expedición por verificar']);
 });
 it.each([{managed:true,folio:'119',expected:'119'},{managed:false,folio:'synthetic-id',expected:'synthetic-id'}])('preserves an assigned or legacy folio: %j',async({managed,folio,expected})=>{
  vi.resetModules();setConfigEnv();global.fetch=vi.fn().mockResolvedValueOnce(jsonResponse({access_token:'fixture-token',expires_in:3600}))
   .mockResolvedValueOnce(jsonResponse({id:'synthetic-id',numbering_managed:managed,folio,display_folio:managed?'AF-119':'PF-synthetic-id',
    missing_fields:[],ready_to_stamp:true,stamp_status:'not_sent',status:'ready_to_stamp',subtotal:100,taxes:16,total:116})) as unknown as typeof fetch;
  const {getBillingDraft}=await import('./digestor-fiscal');expect((await getBillingDraft('synthetic-id')).folio).toBe(expected);
 });
});

describe("consulta de timbrado persistido", () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    clearConfigEnv();
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });
  it('sends the reviewed local day with the stamp request',async()=>{
    vi.resetModules();setConfigEnv();
    const fetchMock=vi.fn().mockResolvedValueOnce(jsonResponse({access_token:'fixture-token',expires_in:3600}))
      .mockResolvedValueOnce(jsonResponse({ok:false,xml_base64:'',draft:{id:'synthetic',missing_fields:[],ready_to_stamp:false,
        stamp_status:'rejected',status:'ready_to_stamp',subtotal:100,taxes:16,total:116}}));
    global.fetch=fetchMock as unknown as typeof fetch;
    const {stampBillingDraft}=await import('./digestor-fiscal');
    await stampBillingDraft('synthetic','2026-12-04');
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body))).toEqual({expected_issue_date:'2026-12-04'});
  });
  it('preserves the explicit local date rejection code from Digestor',async()=>{
    vi.resetModules();setConfigEnv();
    const fetchMock=vi.fn().mockResolvedValueOnce(jsonResponse({access_token:'fixture-token',expires_in:3600}))
      .mockResolvedValueOnce(jsonResponse({detail:{error_code:'LOCAL_ISSUE_DATE_CHANGED',message:'No se envió al PAC'}},422));
    global.fetch=fetchMock as unknown as typeof fetch;
    const {stampBillingDraft}=await import('./digestor-fiscal');
    const error=await stampBillingDraft('synthetic','2026-12-04').catch(error=>error);
    expect(error).toMatchObject({status:422,code:'LOCAL_ISSUE_DATE_CHANGED',message:'No se envió al PAC'});
  });
  it("consulta el draft exacto por GET sin solicitar otro timbre", async () => {
    vi.resetModules();
    setConfigEnv();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "fixture-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ stamp_status: "stamped", uuid: "fixture-uuid", xml_base64: "fixture-xml" }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const { getBillingDraftStampResult } = await import("./digestor-fiscal");
    expect(await getBillingDraftStampResult("draft/one")).toEqual({ stampStatus: "stamped", uuid: "fixture-uuid", xmlBase64: "fixture-xml" });
    expect(fetchMock.mock.calls[1][0]).toBe("https://digestor.test/v1/billing/drafts/draft%2Fone/stamp-result");
    expect(fetchMock.mock.calls[1][1].method).toBe("GET");
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/stamp"))).toBe(false);
  });
  it('retains a REP conflict without retrying the stamp', async()=>{
    vi.resetModules();setConfigEnv();
    const message='El REP ya está timbrado; consulta el estado antes de reintentar';
    const fetchMock=vi.fn()
      .mockResolvedValueOnce(jsonResponse({access_token:'fixture-token',expires_in:3600}))
      .mockResolvedValueOnce(jsonResponse({detail:message},409));
    global.fetch=fetchMock as unknown as typeof fetch;
    const {stampPaymentReceipt}=await import('./digestor-fiscal');
    const {DigestorHttpError}=await import('./digestor-error');
    const error=await stampPaymentReceipt('draft/one','payment/one').catch(error=>error);
    expect(error).toBeInstanceOf(DigestorHttpError);expect(error.status).toBe(409);expect(error.message).toBe(message);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe('https://digestor.test/v1/billing/drafts/draft%2Fone/payments/payment%2Fone/receipt/stamp');
  });
});

const ENV_KEYS = ["DIGESTOR_FISCAL_BASE_URL", "DIGESTOR_FISCAL_USERNAME", "DIGESTOR_FISCAL_PASSWORD"] as const;

function setConfigEnv(): void {
  process.env["DIGESTOR_FISCAL_BASE_URL"] = "https://digestor.test";
  process.env["DIGESTOR_FISCAL_USERNAME"] = "user";
  process.env["DIGESTOR_FISCAL_PASSWORD"] = "pass";
}

function clearConfigEnv(): void {
  for (const key of ENV_KEYS) delete process.env[key];
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe("digestor-fiscal: CSF + validacion de receptor", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.resetModules();
    setConfigEnv();
  });

  afterEach(() => {
    clearConfigEnv();
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("uploadCsfDocument hace login y sube el PDF como multipart", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "tok", expires_in: 3600 }))
      .mockResolvedValueOnce(
        jsonResponse({
          company_id: "c1",
          document_id: null,
          document_type: "csf",
          error: null,
          job_id: "job-1",
          result: null,
          status: "queued",
        }),
      );
    global.fetch = fetchMock as unknown as typeof fetch;

    const { uploadCsfDocument } = await import("./digestor-fiscal");
    const result = await uploadCsfDocument(Buffer.from("pdf-bytes"), "csf.pdf");

    expect(result).toEqual({
      documentId: null,
      documentType: "csf",
      error: null,
      jobId: "job-1",
      result: null,
      status: "queued",
    });

    const uploadCall = fetchMock.mock.calls[1];
    expect(uploadCall[0]).toBe("https://digestor.test/v1/documents");
    expect(uploadCall[1].body).toBeInstanceOf(FormData);
    expect(uploadCall[1].headers.Authorization).toBe("Bearer tok");
  });

  it("getDocumentJobStatus mapea el resultado normalizado cuando el job termina", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "tok", expires_in: 3600 }))
      .mockResolvedValueOnce(
        jsonResponse({
          company_id: "c1",
          document_id: "doc-1",
          document_type: "csf",
          error: null,
          job_id: "job-1",
          result: {
            confidence: 0.94,
            normalized_fields: { rfc: "AAA010101AAA" },
            raw_text: "texto",
            validation_flags: { rfc_format_ok: true },
          },
          status: "done",
        }),
      );
    global.fetch = fetchMock as unknown as typeof fetch;

    const { getDocumentJobStatus } = await import("./digestor-fiscal");
    const result = await getDocumentJobStatus("job-1");

    expect(result.status).toBe("done");
    expect(result.documentId).toBe("doc-1");
    expect(result.result?.normalizedFields).toEqual({ rfc: "AAA010101AAA" });
  });

  it("approveDocument manda notes solo cuando se proporcionan", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "tok", expires_in: 3600 }))
      .mockResolvedValueOnce(
        jsonResponse({ approved_at: "2026-09-22T10:00:00Z", company_id: "c1", document_id: "doc-1", status: "approved" }),
      );
    global.fetch = fetchMock as unknown as typeof fetch;

    const { approveDocument } = await import("./digestor-fiscal");
    const result = await approveDocument("doc-1", "a".repeat(64), "revisado a mano");

    expect(result).toEqual({ approvedAt: "2026-09-22T10:00:00Z", documentId: "doc-1", status: "approved" });
    const approveCall = fetchMock.mock.calls[1];
    expect(JSON.parse(approveCall[1].body as string)).toEqual({ notes: "revisado a mano", confirm_review: true, expected_revision: "a".repeat(64) });
  });

  it("listCsf arma el query string solo con los parametros presentes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "tok", expires_in: 3600 }))
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            {
              cp: "06100",
              curp: null,
              id: "csf-1",
              processing_status: "processed",
              qr_online: true,
              qr_valid: true,
              razon_social: "ACME SA DE CV",
              regimen: "601",
              rfc: "AAA010101AAA",
              uploaded_at: "2026-09-20T10:00:00Z",
            },
          ],
          total: 1,
        }),
      );
    global.fetch = fetchMock as unknown as typeof fetch;

    const { listCsf } = await import("./digestor-fiscal");
    const result = await listCsf({ limit: 5, q: "ACME" });

    expect(result.total).toBe(1);
    expect(result.items[0]?.razonSocial).toBe("ACME SA DE CV");
    expect(fetchMock.mock.calls[1][0]).toBe("https://digestor.test/csf?q=ACME&limit=5");
  });

  it("getCsf incluye crmAutofill mapeado", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "tok", expires_in: 3600 }))
      .mockResolvedValueOnce(
        jsonResponse({
          cp: "06100",
          crm_autofill: { razon_social: "ACME SA DE CV", rfc: "AAA010101AAA" },
          curp: null,
          id: "csf-1",
          processing_status: "processed",
          qr_online: true,
          qr_valid: true,
          razon_social: "ACME SA DE CV",
          regimen: "601",
          rfc: "AAA010101AAA",
          uploaded_at: "2026-09-20T10:00:00Z",
        }),
      );
    global.fetch = fetchMock as unknown as typeof fetch;

    const { getCsf } = await import("./digestor-fiscal");
    const result = await getCsf("csf-1");

    expect(result.crmAutofill).toEqual({ razon_social: "ACME SA DE CV", rfc: "AAA010101AAA" });
  });

  it("validateReceptorFiscalData no hace login (el endpoint no lo exige)", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        fields: { cp: { message: "CP valido", valid: true } },
        pac: null,
        summary: "Datos validos",
        tipo_persona: "moral",
        valid: true,
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const { validateReceptorFiscalData } = await import("./digestor-fiscal");
    const result = await validateReceptorFiscalData({ cp: "06100", regimen: "601", rfc: "AAA010101AAA" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://digestor.test/v1/receptor/validate");
    expect(result.valid).toBe(true);
    expect(result.tipoPersona).toBe("moral");
  });

  it("validateReceptorFiscalData agrega pac_check=true solo si se pide", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        fields: {},
        pac: { available: true, error_code: null, message: "RFC activo", rfc_active: true },
        summary: "ok",
        tipo_persona: "fisica",
        valid: true,
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const { validateReceptorFiscalData } = await import("./digestor-fiscal");
    const result = await validateReceptorFiscalData(
      { cp: "06100", regimen: "601", rfc: "AAA010101AAA" },
      { pacCheck: true },
    );

    expect(fetchMock.mock.calls[0][0]).toBe("https://digestor.test/v1/receptor/validate?pac_check=true");
    expect(result.pac).toEqual({ available: true, errorCode: null, message: "RFC activo", rfcActive: true });
  });

  it("validateReceptorFiscalData propaga el mensaje de error del servicio", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ detail: "RFC invalido" }, 422)) as unknown as typeof fetch;

    const { validateReceptorFiscalData } = await import("./digestor-fiscal");

    await expect(validateReceptorFiscalData({ cp: "06100", regimen: "601", rfc: "MAL" })).rejects.toThrow(
      "RFC invalido",
    );
  });

  it("validateReceptorFiscalData lanza si Digestor Fiscal no esta configurado", async () => {
    clearConfigEnv();
    const { validateReceptorFiscalData } = await import("./digestor-fiscal");

    await expect(validateReceptorFiscalData({ cp: "06100", regimen: "601", rfc: "AAA010101AAA" })).rejects.toThrow(
      "Digestor Fiscal no esta configurado.",
    );
  });
});


describe("explicit fiscal classification transport", () => {
  const originalFetch = global.fetch;
  afterEach(() => { clearConfigEnv(); global.fetch = originalFetch; vi.restoreAllMocks(); });
  it("transmits each reviewed SAT code, unit and full unit precision", async () => {
    vi.resetModules(); setConfigEnv();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "synthetic-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ id: "d1", missing_fields: [], ready_to_stamp: true }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const { createBillingDraft } = await import("./digestor-fiscal");
    await createBillingDraft({ currency: "MXN", customerName: "Synthetic", customerRfc: "AAA010101AAA",
      customerRegimen: "601", customerUseCfdi: "G03", customerZip: "01000", emitterName: "Synthetic",
      emitterRfc: "EKU9003173C9", emitterRegimen: "601", placeOfIssue: "01000", paymentMethod: "PUE", paymentForm: "03",
      items: [{ sku: "NP 01_EXT", description: "Synthetic service", quantity: 1.234567, unitPrice: 12.345678, satProductCode: "80101500", unitCode: "E48" }] });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).items).toEqual([
      { sku: "NP 01_EXT", description: "Synthetic service", quantity: 1.234567, unit_price: 12.345678, sat_product_code: "80101500", unit_code: "E48", tax_object: "02", tax_rate: 0.16 }
    ]);
  });
});

describe('números de parte persistidos en Digestor',()=>{
 const originalFetch=global.fetch;
 afterEach(()=>{clearConfigEnv();global.fetch=originalFetch;vi.restoreAllMocks();});
 it('lee el SKU exacto persistido para verificarlo antes de timbrar',async()=>{
  vi.resetModules();setConfigEnv();
  const fetchMock=vi.fn().mockResolvedValueOnce(jsonResponse({access_token:'synthetic-token',expires_in:3600}))
   .mockResolvedValueOnce(jsonResponse({id:'d1',items:[{sku:'NP 01_EXT',description:'Licencia',quantity:2,unit_price:80}]}));
  global.fetch=fetchMock as unknown as typeof fetch;
  const {getBillingDraft}=await import('./digestor-fiscal');
  expect((await getBillingDraft('d1')).items).toEqual([{sku:'NP 01_EXT',description:'Licencia',quantity:2,unitPrice:80}]);
 });
});

describe("PPD payment transport", () => {
  const originalFetch = global.fetch;
  afterEach(() => { clearConfigEnv(); global.fetch = originalFetch; vi.restoreAllMocks(); });
  it("keeps payment decimal strings and encodes exact draft/payment identifiers", async () => {
    vi.resetModules(); setConfigEnv();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "synthetic", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ id: "payment" }))
      .mockResolvedValueOnce(jsonResponse({ receipt_status: "unknown" }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const { registerBillingPayment, getPaymentReceipt } = await import("./digestor-fiscal");
    const payload = { idempotency_key: "fixture", reference: "BANK", amount: "999999999999.99", paid_at: "2026-10-20T12:00:00Z", payment_form: "03" };
    await registerBillingPayment("draft/one", payload); await getPaymentReceipt("draft/one", "payment/one");
    expect(fetchMock.mock.calls[1][0]).toBe("https://digestor.test/v1/billing/drafts/draft%2Fone/payments");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual(payload);
    expect(fetchMock.mock.calls[2][0]).toBe("https://digestor.test/v1/billing/drafts/draft%2Fone/payments/payment%2Fone/receipt");
    expect(fetchMock.mock.calls[2][1].method).toBe("GET");
  });
});
