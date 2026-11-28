import { notFound } from "next/navigation";

import { GlobalUsersAdministration } from "@/components/configuracion/settings-shell";
import { getCurrentTenantContext } from "@/lib/auth/tenant-context";
import { getAppUsersForSuperAdmin } from "@/lib/db/settings";
import { getActiveTenants } from "@/lib/db/tenants";

export const dynamic = "force-dynamic";

export default async function GlobalAdministrationPage() {
  const tenant = await getCurrentTenantContext();
  if (!tenant?.isSuperAdmin) notFound();

  const [users, tenantOptions] = await Promise.all([
    getAppUsersForSuperAdmin(),
    getActiveTenants(),
  ]);

  return <GlobalUsersAdministration users={users} tenantOptions={tenantOptions} />;
}
