import { UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";

import { hasClerkCredentials } from "@/lib/auth/clerk";
import { isTenantCapabilityEnabled } from "@/lib/db/tenant-capabilities";
import { getCurrentTenantContext } from "@/lib/auth/tenant-context";
import { ExpiryAlertsBell } from "@/components/layout/expiry-alerts-bell";
import { SuiteBrand } from "@/components/layout/suite-brand";
import experience from "@/lib/suite/experience.json";
import type { CSSProperties } from "react";
import { DashboardNav } from "@/components/layout/dashboard-nav";
import { TenantSwitcher } from "@/components/layout/tenant-switcher";
import { getActiveTenants } from "@/lib/db/tenants";
import { getFiscalWorkspaceAccess } from "@/lib/suite/fiscal-workspace";
import { isDigestorFiscalSandboxTenant } from "@/lib/integrations/digestor-routing";
import { recordiaPilotVisible } from "@/lib/integrations/recordia/access";
import { getWinPolicy } from "@/lib/db/won-consolidation";
import { portalEnabled } from "@/lib/suite/portal-access";
import { recurringVisible } from "@/lib/recurring-access";

type DashboardLayoutProps = {
  children: React.ReactNode;
};

const DEV_CLERK_SESSION_COOKIE = "dev_clerk_client_session";

export default async function DashboardLayout({ children }: DashboardLayoutProps) {
  const clerkEnabled = hasClerkCredentials();

  if (clerkEnabled) {
    const { userId } = await auth();
    const cookieStore = await cookies();
    const hasDevClientSession =
      process.env.NODE_ENV === "development" &&
      cookieStore.get(DEV_CLERK_SESSION_COOKIE)?.value === "1";

    if (!userId && !hasDevClientSession) {
      redirect("/sign-in");
    }
  }

  const tenant = await getCurrentTenantContext();

  if (!tenant) {
    return (
      <div className="min-h-screen bg-zinc-100 px-6 py-10">
        <section className="mx-auto max-w-3xl rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-semibold text-zinc-900">Acceso a empresa pendiente</h1>
          <p className="mt-2 text-zinc-600">
            Tu cuenta no tiene una empresa habilitada. Solicita al administrador que revise tu acceso.
          </p>
        </section>
      </div>
    );
  }

  const [crmWorkspaceEnabled, tenantOptions, recordiaEnabled, winPolicy, recurringEnabled] = await Promise.all([
    tenant.isSuperAdmin && isTenantCapabilityEnabled(tenant.id, "crm_workspace_pilot"),
    tenant.isSuperAdmin ? getActiveTenants() : [],
    recordiaPilotVisible(tenant),
    getWinPolicy(tenant.id),
    recurringVisible(tenant),
  ]);
  const showTenantSwitcher = tenant.isSuperAdmin && tenantOptions.length > 1;

  const canAdminister = tenant.isSuperAdmin || tenant.userRole === "owner" || tenant.userRole === "admin";
  const fiscalEnabled = getFiscalWorkspaceAccess(tenant.id).visible;
  const theme = Object.fromEntries(Object.entries(experience.colors).map(([key, value]) => [`--cdc-${key}`, value])) as CSSProperties;

  return (
    <div className="cdc-workspace min-h-screen" style={theme}>
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-6 sm:py-4">
          <SuiteBrand companyName={tenant.name} />
          <div className="flex shrink-0 items-center gap-2 text-sm text-zinc-600 sm:gap-4">
            <ExpiryAlertsBell key={`${tenant.id}:${tenant.userId}`} tenantId={tenant.id} />
            {clerkEnabled ? (
              <UserButton
                appearance={{
                  elements: {
                    avatarBox: "ring-2 ring-zinc-200 shadow-sm",
                    userButtonTrigger: "rounded-full",
                  },
                }}
              />
            ) : <Link href="/sign-in">Activar autenticacion</Link>}
          </div>
          {showTenantSwitcher ? <div className="col-span-2 min-w-0">
            <TenantSwitcher key={`${tenant.id}:${tenant.userId}`} currentSlug={tenant.slug} currentName={tenant.name} options={tenantOptions} />
          </div> : null}
          <div className="col-span-2 min-w-0">
            <DashboardNav recurringEnabled={recurringEnabled} canAdminister={canAdminister} fiscalEnabled={fiscalEnabled} suitePortalEnabled={portalEnabled(tenant.id) && canAdminister} crmWorkspaceEnabled={crmWorkspaceEnabled} recordiaEnabled={recordiaEnabled} procurementEnabled={winPolicy.procurementDraftsEnabled === true} />
          </div>
        </div>
      </header>
      <main className="mx-auto min-w-0 max-w-7xl px-4 py-5 sm:px-6 sm:py-8">
        {isDigestorFiscalSandboxTenant(tenant.id) ? <aside aria-label="Entorno de pruebas"
          className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">Laboratorio fiscal · PAC de pruebas · Sin validez fiscal</p>
          <p className="mt-1">Esta empresa utiliza datos de ensayo y una conexión fiscal independiente.</p>
        </aside> : null}
        {children}
      </main>
    </div>
  );
}
