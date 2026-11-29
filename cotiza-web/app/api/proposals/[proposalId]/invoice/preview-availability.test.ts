import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ tenant: vi.fn(), enabled: vi.fn(), visible: vi.fn(), invoice: vi.fn() }));
vi.mock("@/lib/auth/tenant-context", () => ({ getCurrentTenantContext: m.tenant }));
vi.mock("@/lib/integrations/digestor-fiscal", () => ({ isDigestorFiscalEnabledForTenant: m.enabled }));
vi.mock("@/lib/db/proposals", () => ({ isProposalVisibleToViewer: m.visible }));
vi.mock("@/lib/db/proposal-invoices", () => ({ getProposalInvoiceStatusByTenant: m.invoice }));
import { GET } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  m.tenant.mockResolvedValue({ id: "company-a" });
  m.enabled.mockReturnValue(false);
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("CDC_FISCAL_PREVIEW_TENANT_ID", "company-a");
});
afterEach(() => vi.unstubAllEnvs());

it("explains the assigned preview limitation before reading any fiscal document", async () => {
  const response = await GET(new Request("https://preview.test"), { params: Promise.resolve({ proposalId: "p1" }) });
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: "FISCAL_PREVIEW_UNAVAILABLE", error: expect.stringContaining("misma propuesta en Cotiza de producción") });
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(m.visible).not.toHaveBeenCalled();
  expect(m.invoice).not.toHaveBeenCalled();
});

it.each(["company-b", ""])("does not use the preview assignment for another or missing company: %s", async (id) => {
  m.tenant.mockResolvedValue({ id });
  const response = await GET(new Request("https://preview.test"), { params: Promise.resolve({ proposalId: "p1" }) });
  expect((await response.json()).code).toBe("FISCAL_NOT_ENABLED");
  expect(m.invoice).not.toHaveBeenCalled();
});

it("keeps production capability errors distinct from preview errors", async () => {
  vi.stubEnv("VERCEL_ENV", "production");
  const response = await GET(new Request("https://production.test"), { params: Promise.resolve({ proposalId: "p1" }) });
  expect((await response.json()).code).toBe("FISCAL_NOT_ENABLED");
});
