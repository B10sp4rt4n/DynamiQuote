import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ principal: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/suite/portal-access", () => ({ getPortalPrincipal: m.principal }));
vi.mock("@/lib/suite/portal-store", () => ({ readPortalData: m.read }));
vi.mock("@clerk/nextjs", () => ({ UserButton: () => null }));
vi.mock("@/components/suite/portal-shell", () => ({ PortalShell: () => null }));
import PortalPage from "./page";

beforeEach(() => {
  vi.resetAllMocks(); m.principal.mockResolvedValue({ tenantId: "synthetic" });
  m.read.mockResolvedValue({ state: "ready", data: { operations: [
    { id: "discarded", outcome: "discarded", commercialStatus: "draft", fiscalAttention: "none", cancelled: false },
    { id: "active", outcome: null, commercialStatus: "draft", fiscalAttention: "none", cancelled: false },
  ] } });
});
it("opens the first active operation by default rather than the first historical record", async () => {
  const page = await PortalPage({ searchParams: Promise.resolve({}) });
  expect(page.props).toMatchObject({ selectedId: "active", listView: "activas" });
});
it("honors a history deep link across areas", async () => {
  const page = await PortalPage({ searchParams: Promise.resolve({ area: "Fiscal", vista: "historial", operacion: "discarded" }) });
  expect(page.props).toMatchObject({ area: "Fiscal", listView: "historial", selectedId: "discarded" });
});
it("keeps an explicit discarded selection so the UI can explain the change after refresh", async () => {
  const page = await PortalPage({ searchParams: Promise.resolve({ operacion: "discarded" }) });
  expect(page.props).toMatchObject({ selectedId: "discarded", listView: "activas" });
});
it("does not read source data when the session is unavailable", async () => {
  m.principal.mockResolvedValue(null);
  await PortalPage({ searchParams: Promise.resolve({}) });
  expect(m.read).not.toHaveBeenCalled();
});
