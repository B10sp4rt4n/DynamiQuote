import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ tenant: vi.fn(), update: vi.fn(), toggle: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/auth/tenant-context", () => ({ getCurrentTenantContext: m.tenant }));
vi.mock("@/lib/db/settings", () => ({
  updateManagedUserByTenant: m.update,
  toggleAppUserActivationByTenant: m.toggle,
  deleteManagedUserByTenant: m.remove,
}));
vi.mock("@/lib/utils/rate-limit", () => ({
  getRequestIdentity: () => "test",
  enforceRateLimit: () => ({ allowed: true }),
}));

import { DELETE, PATCH } from "./route";

const actor = { id: "company-a", isSuperAdmin: true, userRole: "superadmin", userId: "actor" };
const context = { params: Promise.resolve({ userId: "target" }) };
const request = (method: string, global = false, body?: object) => new Request(
  `http://localhost/api/settings/users/target${global ? "?scope=global" : ""}`,
  { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) },
);

beforeEach(() => {
  vi.resetAllMocks();
  m.tenant.mockResolvedValue(actor);
  m.update.mockResolvedValue({ userId: "target" });
  m.toggle.mockResolvedValue({ userId: "target" });
  m.remove.mockResolvedValue(true);
});

describe("acciones de usuarios por alcance", () => {
  it.each([false, true])("edición, activación y borrado respetan global=%s", async global => {
    const expectedTenant = global ? null : actor.id;
    expect((await PATCH(request("PATCH", global, { firstName: "Updated" }), context)).status).toBe(200);
    expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ tenantId: expectedTenant, userId: "target" }));
    expect((await PATCH(request("PATCH", global), context)).status).toBe(200);
    expect(m.toggle).toHaveBeenCalledWith(expectedTenant, "target");
    expect((await DELETE(request("DELETE", global), context)).status).toBe(200);
    expect(m.remove).toHaveBeenCalledWith(expectedTenant, "target");
  });

  it("no permite cambiar de empresa desde una pantalla local", async () => {
    expect((await PATCH(request("PATCH", false, { tenantId: "company-b" }), context)).status).toBe(403);
    expect(m.update).not.toHaveBeenCalled();
  });

  it("permite cambiar de empresa desde la administración global", async () => {
    expect((await PATCH(request("PATCH", true, { tenantId: "company-b" }), context)).status).toBe(200);
    expect(m.update).toHaveBeenCalledWith({ tenantId: null, userId: "target", payload: { tenantId: "company-b" } });
  });

  it("un usuario ajeno devuelve 404 en la vista local", async () => {
    m.update.mockResolvedValue(null); m.toggle.mockResolvedValue(null); m.remove.mockResolvedValue(false);
    expect((await PATCH(request("PATCH", false, { firstName: "Updated" }), context)).status).toBe(404);
    expect((await PATCH(request("PATCH"), context)).status).toBe(404);
    expect((await DELETE(request("DELETE"), context)).status).toBe(404);
  });

  it.each(["owner", "admin", "user"])("%s no obtiene acciones globales modificando la URL", async userRole => {
    m.tenant.mockResolvedValue({ ...actor, isSuperAdmin: false, userRole });
    expect((await PATCH(request("PATCH", true, { firstName: "Updated" }), context)).status).toBe(403);
    expect((await PATCH(request("PATCH", true), context)).status).toBe(403);
    expect((await DELETE(request("DELETE", true), context)).status).toBe(403);
    expect(m.update).not.toHaveBeenCalled(); expect(m.toggle).not.toHaveBeenCalled(); expect(m.remove).not.toHaveBeenCalled();
  });

  it("un usuario estándar no puede activar o desactivar usuarios locales", async () => {
    m.tenant.mockResolvedValue({ ...actor, isSuperAdmin: false, userRole: "user" });
    expect((await PATCH(request("PATCH"), context)).status).toBe(403);
    expect(m.toggle).not.toHaveBeenCalled();
  });

  it.each(["owner", "admin"])("%s conserva la activación dentro de su empresa", async userRole => {
    m.tenant.mockResolvedValue({ ...actor, isSuperAdmin: false, userRole });
    expect((await PATCH(request("PATCH"), context)).status).toBe(200);
    expect(m.toggle).toHaveBeenCalledWith(actor.id, "target");
  });

  it("rechaza acciones sin sesión", async () => {
    m.tenant.mockResolvedValue(null);
    expect((await PATCH(request("PATCH"), context)).status).toBe(401);
    expect((await DELETE(request("DELETE"), context)).status).toBe(401);
    expect(m.toggle).not.toHaveBeenCalled(); expect(m.remove).not.toHaveBeenCalled();
  });
});
