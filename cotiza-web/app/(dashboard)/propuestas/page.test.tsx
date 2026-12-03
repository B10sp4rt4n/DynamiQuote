import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
const m = vi.hoisted(() => ({ tenant: vi.fn(), page: vi.fn(), counts: vi.fn(), requested: vi.fn(), redirect: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/auth/tenant-context", () => ({ getCurrentTenantContext: m.tenant }));
vi.mock("@/lib/db/proposals", () => ({ getProposalListPageByTenant: m.page, getProposalListCountsByTenant: m.counts, getProposalSummaryByTenant: m.requested }));
vi.mock("@/components/propuestas/proposal-list", () => ({ ProposalList: () => null }));
import ProposalsPage from "./page";
beforeEach(() => {
  vi.resetAllMocks();
  m.redirect.mockImplementation((href: string) => { throw Error(`redirect:${href}`); });
  m.tenant.mockResolvedValue({ id: "tenant-a", userId: "seller-a", userRole: "user", isSuperAdmin: false });
  m.page.mockResolvedValue({ items: [{ proposalId: "newest" }], hasMore: true });
  m.counts.mockResolvedValue({ all: 21 });
  m.requested.mockResolvedValue({ proposalId: "older" });
});
it("renders only the list and reads its search and pagination on the server", async () => {
  const tree = await ProposalsPage({ searchParams: Promise.resolve({ q: "Fregadora", page: "3", status: "approved" }) });
  expect(m.page).toHaveBeenCalledWith("tenant-a", "seller-a", false, { blockedMargin: false, outcome: "all", status: "approved" }, 40, 20, "Fregadora");
  expect(tree.props).toMatchObject({ proposals: [{ proposalId: "newest" }], hasMore: true, scopeKey: "tenant-a:seller-a" });
  expect(m.requested).not.toHaveBeenCalled();
});
it("redirects an authorized legacy edit link to the exact independent editor", async () => {
  await expect(ProposalsPage({ searchParams: Promise.resolve({ proposalId: "older", status: "approved" }) })).rejects.toThrow("redirect:");
  expect(m.requested).toHaveBeenCalledWith("tenant-a", "older", "seller-a", false);
  expect(m.redirect.mock.calls[0][0]).toBe("/propuestas/older/editar?returnTo=%2Fpropuestas%3Fstatus%3Dapproved");
  expect(m.page).not.toHaveBeenCalled();
});
it.each(["owner", "admin", "superadmin"])("keeps tenant scope for %s access", async role => {
  m.tenant.mockResolvedValue({ id: "tenant-b", userId: "admin-b", userRole: role, isSuperAdmin: role === "superadmin" });
  await expect(ProposalsPage({ searchParams: Promise.resolve({ proposalId: "older" }) })).rejects.toThrow("redirect:");
  expect(m.requested).toHaveBeenCalledWith("tenant-b", "older", "admin-b", true);
});
it("never redirects an unavailable identity to another proposal", async () => {
  m.requested.mockResolvedValue(null);
  expect(renderToStaticMarkup(await ProposalsPage({ searchParams: Promise.resolve({ proposalId: "foreign" }) }))).toContain("La propuesta seleccionada no está disponible");
  expect(m.redirect).not.toHaveBeenCalled();
});
it.each(["", ["older", "newest"]])("rejects an ambiguous or empty identity: %j", async proposalId => {
  expect(renderToStaticMarkup(await ProposalsPage({ searchParams: Promise.resolve({ proposalId }) }))).toContain("La propuesta seleccionada no está disponible");
  expect(m.requested).not.toHaveBeenCalled();
});
it("does not read proposals without a tenant session", async () => {
  m.tenant.mockResolvedValue(null);
  await ProposalsPage({ searchParams: Promise.resolve({ proposalId: "older" }) });
  expect(m.requested).not.toHaveBeenCalled(); expect(m.page).not.toHaveBeenCalled();
});
