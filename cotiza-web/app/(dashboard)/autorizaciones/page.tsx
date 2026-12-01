import Link from "next/link";
import { getCurrentTenantContext } from "@/lib/auth/tenant-context";
import { getApprovalNotices } from "@/lib/db/won-consolidation";
import { listAuthorizationWorklist } from "@/lib/db/authorization-worklist";
import { ApprovalsBoard } from "@/components/autorizaciones/approvals-board";
export const dynamic = "force-dynamic";
export default async function WinApprovalsPage() {
  const tenant = await getCurrentTenantContext();
  if (!tenant?.userId || tenant.authMode !== "clerk") return <p>Inicia sesión para consultar tus autorizaciones.</p>;
  const actor = { ...tenant, userId: tenant.userId };
  const [worklist, notices] = await Promise.all([listAuthorizationWorklist(tenant.id, actor), getApprovalNotices(tenant.id, actor)]);
  return <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 text-zinc-900">
    <h1 className="text-2xl font-bold text-zinc-950">Aceptaciones y autorizaciones</h1>
    {process.env.COTIZA_APPROVAL_ENABLED === "true" && process.env.COTIZA_APPROVAL_TENANT_ID === tenant.id ? <Link className="block min-h-11 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950" href="/autorizacion-verificable">Piloto premium · Autorización verificable y expediente Recordia</Link> : null}
    <p className="text-sm text-zinc-700">{tenant.name} · Seguimiento de solicitudes emitidas y autorizaciones recibidas.</p>
    {tenant.isSuperAdmin || tenant.userRole === "owner" ? <Link className="block text-sm text-blue-800 underline" href="/configuracion/consolidacion">Configurar reglas de esta empresa</Link> : null}
    <ApprovalsBoard key={tenant.id} tenantId={tenant.id} tenantName={tenant.name} cases={worklist.cases} canSeeCompany={worklist.canSeeCompany} notices={notices} />
  </section>;
}
