import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ auth: vi.fn(), user: vi.fn(), tenant: vi.fn(), configured: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { app_users: { findUnique: mocks.user } } }));
vi.mock("@/lib/auth/tenant-context", () => ({ getCurrentTenantContext: mocks.tenant }));
vi.mock("@/lib/auth/clerk", () => ({ hasClerkCredentials: mocks.configured }));
import { getPortalPrincipal, PORTAL_TENANT } from "./portal-access";
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("VERCEL_ENV", "preview"); vi.stubEnv("CDC_PORTAL_PREVIEW_ENABLED", "true");
  vi.stubEnv("CDC_PORTAL_CLERK_ISSUER", "https://issuer.example"); mocks.configured.mockReturnValue(true);
  mocks.auth.mockResolvedValue({ userId: "user-exact", sessionClaims: { iss: "https://issuer.example" } });
  mocks.user.mockResolvedValue({ user_id: "user-exact", tenant_id: PORTAL_TENANT, active: true, role: "admin", first_name: "Test" });
  mocks.tenant.mockResolvedValue({ id: PORTAL_TENANT, name: "SynAppsSys" });
});
afterEach(() => vi.unstubAllEnvs());
it("requires an exact active local identity and returns only the assigned tenant", async () => {
  expect(await getPortalPrincipal()).toMatchObject({ subject: "user-exact", tenantId: PORTAL_TENANT });
  expect(mocks.user).toHaveBeenCalledWith(expect.objectContaining({ where: { user_id: "user-exact" } }));
});
it.each([null, { userId: null }, { userId: "user-exact", sessionClaims: { iss: "https://other.example" } }])("denies an absent or unexpected verified session", async session => {
  mocks.auth.mockResolvedValue(session ?? {}); expect(await getPortalPrincipal()).toBeNull(); expect(mocks.user).not.toHaveBeenCalled();
});
it.each([null, { active: false }, { active: true, tenant_id: "other", role: "superadmin" }, { active: true, tenant_id: PORTAL_TENANT, role: "user" }])("denies missing, revoked or out-of-scope local membership", async user => {
  mocks.user.mockResolvedValue(user); expect(await getPortalPrincipal()).toBeNull();
});
it("does not inherit a superadmin's switched tenant", async () => {
  mocks.tenant.mockResolvedValue({ id: "other" }); expect(await getPortalPrincipal()).toBeNull();
});
it("does not activate in production or without an explicit flag", async () => {
  vi.stubEnv("VERCEL_ENV", "production"); expect(await getPortalPrincipal()).toBeNull();
  vi.stubEnv("VERCEL_ENV", "preview"); vi.stubEnv("CDC_PORTAL_PREVIEW_ENABLED", "false"); expect(await getPortalPrincipal()).toBeNull();
});
it("does not use bootstrap when Clerk is unavailable", async () => {
  mocks.configured.mockReturnValue(false); expect(await getPortalPrincipal()).toBeNull(); expect(mocks.auth).not.toHaveBeenCalled();
});
