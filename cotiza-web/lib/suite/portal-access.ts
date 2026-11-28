import "server-only";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db/prisma";
import { getCurrentTenantContext } from "@/lib/auth/tenant-context";
import { hasClerkCredentials } from "@/lib/auth/clerk";

export const PORTAL_TENANT = "389b6cc1-2f8d-4fe4-bc3d-f50f92df3157";

export function portalEnabled(tenantId: string) {
  return process.env.VERCEL_ENV === "preview" &&
    process.env.CDC_PORTAL_PREVIEW_ENABLED === "true" && tenantId === PORTAL_TENANT;
}

export async function getPortalPrincipal() {
  // No bootstrap, development cookies, metadata roles or fuzzy account lookup.
  if (!hasClerkCredentials()) return null;
  const session = await auth();
  if (!session.userId || !session.sessionClaims?.iss ||
    session.sessionClaims.iss !== process.env.CDC_PORTAL_CLERK_ISSUER) return null;
  const user = await prisma.app_users.findUnique({
    where: { user_id: session.userId },
    select: { user_id: true, tenant_id: true, active: true, role: true, first_name: true },
  });
  if (!user?.active || user.tenant_id !== PORTAL_TENANT ||
    !["superadmin", "owner", "admin"].includes(user.role)) return null;
  const tenant = await getCurrentTenantContext();
  if (!tenant || tenant.id !== user.tenant_id || !portalEnabled(tenant.id)) return null;
  return { subject: user.user_id, issuer: session.sessionClaims.iss,
    tenantId: tenant.id, company: tenant.name, name: user.first_name, role: user.role };
}
