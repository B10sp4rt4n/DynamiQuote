import "server-only";
import { Pool } from "pg";
import { prisma } from "@/lib/db/prisma";
import { validatePortalEvidence, reconcilePortalOperations } from "./portal-evidence";
import type { getPortalPrincipal } from "./portal-access";

let pool: Pool | undefined;
export async function readPortalData(principal: NonNullable<Awaited<ReturnType<typeof getPortalPrincipal>>>) {
  if (!process.env.CDC_PORTAL_CIMA_DATABASE_URL) return { state: "unavailable" as const };
  pool ??= new Pool({ connectionString: process.env.CDC_PORTAL_CIMA_DATABASE_URL,
    max: 2, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, statement_timeout: 8000 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await client.query<{ evidence: unknown }>(
      "SELECT cdc_portal.read_evidence($1,$2,$3) AS evidence", [principal.issuer, principal.subject, principal.tenantId]);
    const raw = result.rows[0]?.evidence;
    if (!raw) return { state: "forbidden" as const };
    if ((raw as { state?: string }).state === "no_snapshot") return { state: "empty" as const };
    const evidence = validatePortalEvidence(raw, principal.tenantId);
    const proposals = await prisma.proposals.findMany({
      where: { tenant_id: principal.tenantId, proposal_id: { in: evidence.payload.cases.map(c => c.proposal_id) } },
      select: { proposal_id: true, tenant_id: true, status: true, outcome: true,
        invoice_draft_id: true, invoice_uuid: true, opportunity_id: true,
        formal_proposals: { orderBy: { created_at: "desc" }, take: 1,
          select: { proposal_number: true, subject: true, recipient_company: true } } },
    });
    const operations = reconcilePortalOperations(evidence, proposals.map(p => ({
      id: p.proposal_id, tenantId: p.tenant_id, status: p.status, outcome: p.outcome,
      uuid: p.invoice_uuid, draftId: p.invoice_draft_id, opportunityId: p.opportunity_id,
      number: p.formal_proposals[0]?.proposal_number ?? null, subject: p.formal_proposals[0]?.subject ?? null,
      client: p.formal_proposals[0]?.recipient_company ?? null,
    })));
    return { state: "ready" as const, data: { company: principal.company, name: principal.name,
      role: principal.role, tenantId: principal.tenantId, readAt: evidence.readAt,
      cutAt: evidence.capturedAt, hash: evidence.payloadSha256, operations } };
  } finally {
    try { await client.query("ROLLBACK"); } finally { client.release(); }
  }
}
