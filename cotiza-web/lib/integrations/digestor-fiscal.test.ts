import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// digestor-fiscal.ts usa "server-only" -- mock para tests sin runtime de Next.js.
vi.mock("server-only", () => ({}));

describe("consulta de timbrado persistido", () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    clearConfigEnv();
    global.fetch = originalFetch;
    vi.restoreAllMocks();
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
