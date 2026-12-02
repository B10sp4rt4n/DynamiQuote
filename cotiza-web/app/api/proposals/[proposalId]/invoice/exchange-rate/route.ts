import { NextResponse } from "next/server";
import { getCurrentTenantContext } from "@/lib/auth/tenant-context";
import { isProposalVisibleToViewer } from "@/lib/db/proposals";
import { isDigestorFiscalEnabledForTenant } from "@/lib/integrations/digestor-fiscal";
import { getOfficialInvoiceExchangeRate } from "@/lib/integrations/exchange-rate";

export async function GET(_: Request, context: { params: Promise<{ proposalId: string }> }) {
  const tenant = await getCurrentTenantContext();
  if (!tenant) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  if (!isDigestorFiscalEnabledForTenant(tenant.id)) return NextResponse.json({ error: "Facturación no habilitada" }, { status: 403 });
  const { proposalId } = await context.params;
  const all = tenant.isSuperAdmin || tenant.userRole === "owner" || tenant.userRole === "admin";
  if (!await isProposalVisibleToViewer(tenant.id, proposalId, tenant.userId, all)) return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
  try { return NextResponse.json({ reference: await getOfficialInvoiceExchangeRate() }, { headers: { "Cache-Control": "no-store" } }); }
  catch { return NextResponse.json({ error: "No se confirmó el tipo de cambio oficial. Puedes volver a consultar o capturar uno revisado manualmente." }, { status: 502 }); }
}
