import type { TenantContext } from "@/lib/auth/tenant-context";

type UserManagementScope =
  | { global: boolean; tenantId: string | null }
  | { error: string; status: number };

// Platform privileges do not implicitly change the scope of a tenant screen.
// Cross-tenant operations require an explicit global request and a superadmin.
export function resolveUserManagementScope(
  tenant: Pick<TenantContext, "id" | "isSuperAdmin" | "userRole">,
  request: Request,
): UserManagementScope {
  const scope = new URL(request.url).searchParams.get("scope") ?? "tenant";
  if (scope !== "tenant" && scope !== "global") {
    return { error: "Alcance de administración inválido", status: 422 };
  }

  if (scope === "global" && !tenant.isSuperAdmin) {
    return { error: "Solo superadmin puede acceder a la administración global", status: 403 };
  }

  if (!tenant.isSuperAdmin && tenant.userRole !== "owner" && tenant.userRole !== "admin") {
    return { error: "No tienes permisos para administrar usuarios", status: 403 };
  }

  return { global: scope === "global", tenantId: scope === "global" ? null : tenant.id };
}
