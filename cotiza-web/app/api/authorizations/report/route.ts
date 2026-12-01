import { renderToBuffer } from "@react-pdf/renderer";
import { getCurrentTenantContext } from "@/lib/auth/tenant-context";
import { WinError } from "@/lib/db/won-consolidation";
import { listAuthorizationWorklist } from "@/lib/db/authorization-worklist";
import { approvalMatchesPerspective } from "@/lib/domain/approval-worklist";
import { APPROVAL_REPORT_SCOPES, filterApprovalReport, type ApprovalReportScope } from "@/lib/domain/approval-report";
import { ApprovalReportDocument } from "@/lib/pdf/approval-report-document";
import { enforceRateLimit } from "@/lib/utils/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const error = (message: string, status: number, headers: Record<string, string> = {}) => new Response(message, { status, headers: { ...privateHeaders, ...headers, "Content-Type": "text/plain; charset=utf-8" } });

export async function GET(request: Request) {
  const tenant = await getCurrentTenantContext();
  if (!tenant?.userId || tenant.authMode !== "clerk") return error("Inicia sesión en Cotiza para generar el reporte.", 401);
  const params = new URL(request.url).searchParams;
  if (params.get("tenant") !== tenant.id) return error("La empresa activa cambió. Vuelve a Autorizaciones y genera el reporte de nuevo.", 409);
  const scope = params.get("scope") ?? "pending";
  const perspective = params.get("perspective") ?? "sent", audience = params.get("audience") ?? "personal";
  const search = (params.get("q") ?? "").trim();
  if (!["sent", "received"].includes(perspective) || !["personal", "company"].includes(audience) || !Object.hasOwn(APPROVAL_REPORT_SCOPES, scope) || search.length > 200 || ![null, "0", "1"].includes(params.get("download"))) return error("Revisa las opciones del reporte y vuelve a intentarlo.", 400);
  const limit = enforceRateLimit(`approval-report:${tenant.id}:${tenant.userId}`, 10, 60_000);
  if (!limit.allowed) return error("Espera un momento antes de generar otro reporte.", 429, { "Retry-After": String(Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000))) });
  try {
    const worklist = await listAuthorizationWorklist(tenant.id, { ...tenant, userId: tenant.userId });
    if (audience === "company" && !worklist.canSeeCompany) return error("Tu acceso permite generar reportes de tu propia actividad.", 403);
    const view = perspective as "sent" | "received", access = audience as "personal" | "company";
    const cases = worklist.cases.filter(item => approvalMatchesPerspective(item, view, access));
    const generatedAt = new Date();
    const report = { tenantName: tenant.name, generatedBy: tenant.userDisplayName || "Usuario autorizado", generatedAt: generatedAt.toISOString(),
      scope: scope as ApprovalReportScope, perspective: view, audience: access, search, cases: filterApprovalReport(cases, scope as ApprovalReportScope, search) };
    const buffer = await renderToBuffer(ApprovalReportDocument({ report }));
    const date = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "America/Mexico_City" }).format(generatedAt);
    const filename = tenant.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 70) || "empresa";
    return new Response(new Uint8Array(buffer), { headers: { ...privateHeaders, "Content-Type": "application/pdf",
      "Content-Disposition": `${params.get("download") === "1" ? "attachment" : "inline"}; filename="Autorizaciones_${filename}_${date}.pdf"` } });
  } catch (cause) {
    if (cause instanceof WinError) return error(cause.status === 403 ? "No tienes acceso a los expedientes de esta empresa." : "No se pudo consultar el reporte. Recarga Autorizaciones.", cause.status);
    console.error("[approval-report] No se pudo generar el PDF", cause instanceof Error ? cause.name : "unknown");
    return error("No se pudo generar el reporte. Intenta de nuevo desde Autorizaciones.", 500);
  }
}
