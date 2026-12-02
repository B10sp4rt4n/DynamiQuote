import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ tenant: vi.fn(), list: vi.fn(), render: vi.fn(), document: vi.fn(), limit: vi.fn() }));
vi.mock("@/lib/auth/tenant-context", () => ({ getCurrentTenantContext: m.tenant }));
vi.mock("@/lib/db/won-consolidation", () => ({ WinError: class extends Error { constructor(message: string, public status = 409) { super(message); } } }));
vi.mock("@/lib/db/authorization-worklist", () => ({ listAuthorizationWorklist: m.list }));
vi.mock("@react-pdf/renderer", () => ({ renderToBuffer: m.render }));
vi.mock("@/lib/pdf/approval-report-document", () => ({ ApprovalReportDocument: m.document }));
vi.mock("@/lib/utils/rate-limit", () => ({ enforceRateLimit: m.limit }));
import { GET } from "./route";
import { WinError } from "@/lib/db/won-consolidation";
import { approvalReportCase } from "@/tests/fixtures/approval-report";
const request = (query = "tenant=a") => new Request(`https://cotiza.example.test/api/authorizations/report?${query}`);
beforeEach(() => {
  vi.clearAllMocks(); m.tenant.mockResolvedValue({ id: "a", name: "Empresa A", userId: "seller", userDisplayName: "Vendedor", userRole: "user", isSuperAdmin: false, authMode: "clerk" });
  m.list.mockResolvedValue({ cases: [approvalReportCase(), approvalReportCase({ proposalId: "withdrawn", projectName: "Vaporizador", state: "cancelled" })], canSeeCompany: false });
  m.render.mockResolvedValue(Buffer.from("%PDF-1.7\nsynthetic")); m.document.mockImplementation(input => input);
  m.limit.mockReturnValue({ allowed: true, remaining: 9, resetAt: Date.now() + 60000 });
});
it("requires an authenticated Clerk actor and refuses stale or foreign tenant selection before reading data", async () => {
  expect((await GET(request("tenant=b"))).status).toBe(409); expect(m.list).not.toHaveBeenCalled();
  expect((await GET(request(""))).status).toBe(409);
  m.tenant.mockResolvedValue({ userId: "bootstrap:a", authMode: "bootstrap" }); expect((await GET(request())).status).toBe(401);
  m.tenant.mockResolvedValue(null); expect((await GET(request())).status).toBe(401);
});
it("rechecks live access, exports only the selected cases and returns a private printable PDF", async () => {
  const response = await GET(request("tenant=a&q=hidrolavadora"));
  expect(response.status).toBe(200); expect(response.headers.get("content-type")).toBe("application/pdf");
  expect(response.headers.get("content-disposition")).toMatch(/^inline; filename="Autorizaciones_Empresa_A_/);
  expect(response.headers.get("cache-control")).toBe("private, no-store"); expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(await response.text()).toMatch(/^%PDF/); expect(m.list).toHaveBeenCalledExactlyOnceWith("a", expect.objectContaining({ userId: "seller", userRole: "user" }));
  expect(m.document.mock.calls[0][0].report.cases.map((item: { proposalId: string }) => item.proposalId)).toEqual(["synthetic-internal-id"]);
});
it("supports history downloads and an empty search without silently falling back to all records", async () => {
  const response = await GET(request("tenant=a&scope=history&download=1"));
  expect(response.headers.get("content-disposition")).toMatch(/^attachment;/);
  expect(m.document.mock.calls[0][0].report.cases.map((item: { proposalId: string }) => item.proposalId)).toEqual(["withdrawn"]);
  await GET(request("tenant=a&scope=all&q=no-match")); expect(m.document.mock.calls[1][0].report.cases).toEqual([]);
});
it("does not render after invalid input, rate limiting or revoked access", async () => {
  expect((await GET(request("tenant=a&scope=anything"))).status).toBe(400); expect(m.list).not.toHaveBeenCalled();
  m.limit.mockReturnValue({ allowed: false, resetAt: Date.now() + 60000 }); const limited = await GET(request());
  expect(limited.status).toBe(429); expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0); expect(m.list).not.toHaveBeenCalled();
  m.limit.mockReturnValue({ allowed: true }); m.list.mockRejectedValue(new WinError("Revoked", 403));
  expect((await GET(request())).status).toBe(403); expect(m.render).not.toHaveBeenCalled();
});
it("cannot export company records through a forged audience and independently filters sender and receiver PDF requests", async () => {
  m.list.mockResolvedValue({ cases: [approvalReportCase({ proposalId: "sent", receivedByMe: false }), approvalReportCase({ proposalId: "received", sentByMe: false })], canSeeCompany: false });
  expect((await GET(request("tenant=a&audience=company"))).status).toBe(403); expect(m.render).not.toHaveBeenCalled();
  await GET(request("tenant=a&perspective=received")); expect(m.document.mock.calls[0][0].report.cases.map((item: { proposalId: string }) => item.proposalId)).toEqual(["received"]);
  await GET(request("tenant=a&perspective=sent")); expect(m.document.mock.calls[1][0].report.cases.map((item: { proposalId: string }) => item.proposalId)).toEqual(["sent"]);
  expect((await GET(request("tenant=a&perspective=unknown"))).status).toBe(400);
});
