import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ tenant: vi.fn(), users: vi.fn(), tenants: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth/tenant-context", () => ({ getCurrentTenantContext: m.tenant }));
vi.mock("@/lib/db/settings", () => ({ getAppUsersForSuperAdmin: m.users }));
vi.mock("@/lib/db/tenants", () => ({ getActiveTenants: m.tenants }));
vi.mock("@/components/configuracion/settings-shell", () => ({ GlobalUsersAdministration: () => null }));

import GlobalAdministrationPage from "./page";

beforeEach(() => { vi.resetAllMocks(); m.users.mockResolvedValue([{ userId: "a" }, { userId: "b" }]); m.tenants.mockResolvedValue([]); });

it.each([null, { isSuperAdmin: false, userRole: "owner" }, { isSuperAdmin: false, userRole: "admin" }, { isSuperAdmin: false, userRole: "user" }])(
  "rechaza acceso directo sin superadmin antes de consultar usuarios",
  async tenant => {
    m.tenant.mockResolvedValue(tenant);
    await expect(GlobalAdministrationPage()).rejects.toThrow("NOT_FOUND");
    expect(m.users).not.toHaveBeenCalled(); expect(m.tenants).not.toHaveBeenCalled();
  },
);

it("entrega la lista global únicamente al superadmin", async () => {
  m.tenant.mockResolvedValue({ isSuperAdmin: true });
  const page = await GlobalAdministrationPage();
  expect(page.props.users).toEqual([{ userId: "a" }, { userId: "b" }]);
  expect(m.users).toHaveBeenCalledOnce(); expect(m.tenants).toHaveBeenCalledOnce();
});
