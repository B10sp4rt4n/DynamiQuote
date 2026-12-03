import { beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
const m = vi.hoisted(() => ({ tenant: vi.fn(), summary: vi.fn() }));
vi.mock("@/lib/auth/tenant-context", () => ({ getCurrentTenantContext: m.tenant }));
vi.mock("@/lib/db/proposals", () => ({ getProposalSummaryByTenant: m.summary }));
vi.mock("@/components/propuestas/proposal-shell", () => ({ ProposalEditor: () => null }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));
import ProposalEditPage from "./page";
const page = (returnTo = "/propuestas?status=draft&page=3") => ProposalEditPage({ params: Promise.resolve({ proposalId: "older" }), searchParams: Promise.resolve({ returnTo }) });
beforeEach(() => { vi.resetAllMocks(); m.tenant.mockResolvedValue({ id: "t1", userId: "seller", userRole: "user", name: "Empresa" }); m.summary.mockResolvedValue({ proposalId: "older", formal: null, status: "draft" }); });
it("loads the exact selected proposal with the viewer and tenant scope", async () => {
  const tree = await page();
  expect(m.summary).toHaveBeenCalledWith("t1", "older", "seller", false);
  expect(tree.props).toMatchObject({ proposal: { proposalId: "older" }, returnTo: "/propuestas?status=draft&page=3", canForceIssuance: false });
});
it.each(["owner", "admin", "superadmin"])("retains tenant scope for %s", async role => {
  m.tenant.mockResolvedValue({ id: "t2", userId: "manager", userRole: role, isSuperAdmin: role === "superadmin" });
  await page(); expect(m.summary).toHaveBeenCalledWith("t2", "older", "manager", true);
});
it("rejects a foreign or missing proposal and never opens the most recent one", async () => {
  m.summary.mockResolvedValue(null); expect(renderToStaticMarkup(await page())).toContain("Propuesta no encontrada");
});
it("does not load an editor without authentication", async () => {
  m.tenant.mockResolvedValue(null); await page(); expect(m.summary).not.toHaveBeenCalled();
});
it("restricts the return link to the local list", async () => {
  expect((await page("https://outside.example/")).props.returnTo).toBe("/propuestas");
});
