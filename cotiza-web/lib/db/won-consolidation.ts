import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { hasAnotherBusinessWin } from "./commercial-win-guard";
import { applicableRules, isSatisfied, mayApprove, minimumDecisionEvidenceLength, winPolicySchema, type WinAction, type WinActor, type WinCase, type WinPolicyVersion, type WinView } from "@/lib/domain/won-consolidation";
import { closeDateInstant, earliestCommercialStart, isValidCloseDate, mexicoCalendarDate } from "@/lib/domain/commercial-close-date";
import { procurementEligibility, validateProcurementBasis, type ProcurementAction, type ProcurementBasis, type ProcurementView } from "@/lib/domain/procurement-draft";
import { invalidateProcurementInTransaction, prepareProcurementInTransaction, procurementClosureKey, procurementTablesReady, readProcurementDrafts, updateProcurementInTransaction } from "./procurement-store";
import { isCustomerEvidencePending } from "@/lib/domain/customer-confirmation";
import { MAX_CUSTOMER_EVIDENCE_TOTAL_BYTES, readCustomerEvidence, storeCustomerEvidence, type CustomerEvidenceUpload } from "./customer-evidence";
import { parseCustomerEmail } from "@/lib/customer-email";
import { approvalProjectName, type ApprovalCaseSummary } from "@/lib/domain/approval-worklist";

type Tx = Prisma.TransactionClient;
export class WinError extends Error {
  constructor(message: string, public status = 409) { super(message); }
}
export async function lockWinPolicy(tx: Tx, tenantId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`win-policy:${tenantId}`}, 0))::text`;
}
export async function readWinPolicy(tx: Tx, tenantId: string): Promise<WinPolicyVersion> {
  const rows = await tx.$queryRaw<{ revision: number; policy: unknown }[]>`SELECT revision, policy FROM win_policies WHERE tenant_id=${tenantId}`;
  const row = rows?.[0];
  return row ? { ...winPolicySchema.parse(row.policy), revision: row.revision } : { rules: [], revision: 0 };
}
export function getWinPolicy(tenantId: string) { return readWinPolicy(prisma, tenantId); }
async function readCase(tx: Tx, tenantId: string, proposalId: string): Promise<WinCase | null> {
  const rows = await tx.$queryRaw<{ snapshot: WinCase }[]>`SELECT snapshot FROM win_cases WHERE tenant_id=${tenantId} AND proposal_id=${proposalId}`;
  return rows?.[0]?.snapshot ?? null;
}
async function audit(tx: Tx, tenantId: string, proposalId: string, actorId: string, type: string, payload: object) {
  await tx.proposal_audit_events.create({ data: { event_id: randomUUID(), event_hash: randomUUID(), tenant_id: tenantId, proposal_id: proposalId,
    created_at: new Date(), event_type: type, payload: JSON.stringify({ ...payload, actorUserId: actorId }) } });
}
async function saveCase(tx: Tx, tenantId: string, proposalId: string, value: WinCase, actorId: string, action: string) {
  await tx.$executeRaw`INSERT INTO win_cases(tenant_id,proposal_id,revision,snapshot) VALUES(${tenantId},${proposalId},${value.revision},${JSON.stringify(value)}::jsonb)
    ON CONFLICT(tenant_id,proposal_id) DO UPDATE SET revision=EXCLUDED.revision,snapshot=EXCLUDED.snapshot`;
  await audit(tx, tenantId, proposalId, actorId, "win_consolidation", { action, snapshot: value });
}
// Call under the proposal row lock. Historical wins without a case are untouched.
export async function invalidateWinCase(tx: Tx, tenantId: string, proposalId: string, actorId: string, reason: string) {
  const current = await readCase(tx, tenantId, proposalId);
  if (!current || current.cancelledAt) return;
  if (reason === "document_changed" && current.consolidatedAt) throw new WinError("Retira primero el resultado ganado antes de cambiar el documento consolidado");
  await saveCase(tx, tenantId, proposalId, { ...current, revision: current.revision + 1, cancelledAt: new Date().toISOString() }, actorId, reason);
  await invalidateProcurementInTransaction(tx, tenantId, proposalId, actorId, reason);
}
// Direct outcome PATCH cannot bypass either the current policy or a pinned open circuit.
export async function requiresWinCircuit(tx: Tx, tenantId: string, proposalId: string) {
  const policy = await readWinPolicy(tx, tenantId);
  const current = await readCase(tx, tenantId, proposalId);
  return policy.customerEvidenceRequired === true || policy.procurementDraftsEnabled === true || policy.rules.length > 0 || Boolean(current && !current.cancelledAt);
}
async function liveActor(tx: Tx, tenantId: string, actor: WinActor): Promise<WinActor> {
  const user = await tx.app_users.findFirst({ where: { user_id: actor.userId, active: true }, select: { tenant_id: true, role: true } });
  if (!user || !(user.tenant_id === tenantId || (actor.isSuperAdmin && user.role === "superadmin"))) throw new WinError("Sin acceso a esta empresa", 403);
  if (!["owner", "admin", "user", "superadmin"].includes(user.role)) throw new WinError("Rol no autorizado", 403);
  return { userId: actor.userId, userRole: user.role as WinActor["userRole"], isSuperAdmin: actor.isSuperAdmin && user.role === "superadmin" };
}
export function getLiveApprovalActor(tenantId: string, actor: WinActor) { return liveActor(prisma, tenantId, actor); }
function canManage(actor: WinActor) { return actor.isSuperAdmin || actor.userRole === "owner"; }
function canSeeAll(actor: WinActor) { return canManage(actor) || actor.userRole === "admin"; }
async function document(tx: Tx, tenantId: string, proposalId: string, actor: WinActor) {
  const proposal = await tx.proposals.findFirst({ where: { tenant_id: tenantId, proposal_id: proposalId } });
  if (!proposal) throw new WinError("Propuesta no encontrada", 404);
  if (!canSeeAll(actor) && proposal.created_by_user_id !== actor.userId) {
    const current = await readCase(tx, tenantId, proposalId);
    if (!current || !current.rules.some(rule => mayApprove(rule, actor, proposal.created_by_user_id))) throw new WinError("Propuesta no encontrada", 404);
  }
  const [items, formal, integrated] = await Promise.all([
    tx.proposal_items.findMany({ where: { tenant_id: tenantId, proposal_id: proposalId, status: { not: "deleted" } }, orderBy: [{ item_number: "asc" }, { item_id: "asc" }],
      select: { item_id: true, item_number: true, sku: true, description: true, quantity: true, cost_unit: true, price_unit: true, subtotal_cost: true, subtotal_price: true, origin: true, component_type: true } }),
    tx.formal_proposals.findMany({ where: { tenant_id: tenantId, proposal_id: proposalId }, orderBy: [{ created_at: "desc" }, { proposal_doc_id: "asc" }],
      select: { proposal_doc_id: true, quote_id: true, recipient_company: true, recipient_email: true, recipient_contact_name: true, currency: true, terms_and_conditions: true, subject: true, custom_intro: true, objective: true, valid_until: true, iva_rate: true, iva_included: true } }),
    tx.proposal_integrated_node.findFirst({ where: { tenant_id: tenantId, proposal_id: proposalId }, select: { total_price: true } }),
  ]);
  const fingerprint = createHash("sha256").update(JSON.stringify({ status: proposal.status, origin: proposal.origin, opportunity: proposal.opportunity_id,
    owner: proposal.created_by_user_id, items, formal, total: integrated?.total_price ?? null })).digest("hex");
  return { proposal, fingerprint, items, formal, amount: integrated?.total_price === null || integrated?.total_price === undefined ? null : Number(integrated.total_price), currency: formal[0]?.currency ?? null };
}
export async function listWinCases(tenantId: string, inputActor: WinActor): Promise<ApprovalCaseSummary[]> {
  return prisma.$transaction(async tx => {
    const actor = await liveActor(tx, tenantId, inputActor);
    const rows = await tx.$queryRaw<{ proposal_id: string; snapshot: WinCase; created_by_user_id: string | null; outcome: string | null;
      proposal_number: string | null; recipient_company: string | null; subject: string | null; title: string | null; opportunity_number: string | null;
      proposal_name: string | null; total_price: Prisma.Decimal | null; currency: string | null }[]>`
      SELECT c.proposal_id,c.snapshot,p.created_by_user_id,p.outcome,f.proposal_number,f.recipient_company,f.subject,
        o.title,o.opportunity_number,q.proposal_name,COALESCE(n.total_price,i.subtotal) AS total_price,f.currency FROM win_cases c
      JOIN proposals p ON p.tenant_id=c.tenant_id AND p.proposal_id=c.proposal_id
      LEFT JOIN LATERAL (SELECT proposal_number,recipient_company,subject,currency,quote_id FROM formal_proposals f
        WHERE f.tenant_id=p.tenant_id AND f.proposal_id=p.proposal_id ORDER BY created_at DESC,proposal_doc_id LIMIT 1) f ON true
      LEFT JOIN quotes q ON q.tenant_id=p.tenant_id AND q.quote_id=f.quote_id
      LEFT JOIN opportunities o ON o.tenant_id=p.tenant_id AND o.opportunity_id=p.opportunity_id
      LEFT JOIN proposal_integrated_node n ON n.tenant_id=p.tenant_id AND n.proposal_id=p.proposal_id
      LEFT JOIN LATERAL (SELECT SUM(subtotal_price) AS subtotal FROM proposal_items i
        WHERE i.tenant_id=p.tenant_id AND i.proposal_id=p.proposal_id AND i.status<>'deleted') i ON true
      WHERE c.tenant_id=${tenantId} ORDER BY (c.snapshot->>'acceptedAt') DESC,c.proposal_id`;
    const visible = rows.filter(row => canSeeAll(actor) || row.created_by_user_id === actor.userId || row.snapshot.rules.some(rule => mayApprove(rule, actor, row.created_by_user_id)));
    const ids = [...new Set(visible.flatMap(row => [row.snapshot.acceptedBy, ...row.snapshot.rules.flatMap(rule => rule.approverUserIds), ...Object.values(row.snapshot.decisions).map(decision => decision.actorId)]))];
    const users = ids.length ? await tx.app_users.findMany({ where: { tenant_id: tenantId, user_id: { in: ids } }, select: { user_id: true, first_name: true, last_name: true } }) : [];
    const names = new Map(users.map(user => [user.user_id, `${user.first_name} ${user.last_name}`.trim() || "Responsable por confirmar"]));
    const roles = { owner: "Propietario de la empresa", admin: "Administrador", user: "Usuario autorizado", superadmin: "Superadministrador" };
    return Promise.all(visible.map(async row => {
      const current = row.snapshot;
      let state: WinView["state"] = row.outcome === "won" ? current.consolidatedAt ? "consolidated" : "legacy" : current.cancelledAt ? "cancelled" : "pending";
      if (state === "pending") {
        const doc = await document(tx, tenantId, row.proposal_id, actor);
        state = project(tenantId, row.proposal_id, { revision: current.policyRevision, rules: current.rules }, current, doc, actor).state;
      }
      return { proposalId: row.proposal_id, proposalNumber: row.proposal_number, customer: row.recipient_company,
        phase: "consolidation" as const, sentByMe: row.created_by_user_id === actor.userId || current.acceptedBy === actor.userId,
        receivedByMe: current.rules.some(rule => mayApprove(rule, actor, row.created_by_user_id)), requestedAt: current.acceptedAt, requesterName: names.get(current.acceptedBy) ?? "Responsable registrado",
        decisions: current.rules.flatMap(rule => { const decision = current.decisions[rule.id]; return decision ? [{ id: `${current.acceptedAt}:${rule.id}:${decision.actorId}:${decision.decision}:${decision.recordedAt}`, label: rule.label, decision: decision.decision,
          actorName: names.get(decision.actorId) ?? "Responsable registrado", recordedAt: decision.recordedAt, reason: decision.evidence || (decision.decision === "approved" ? "Sin comentarios" : "Sin motivo registrado"), current: true }] : []; }),
        projectName: approvalProjectName(row.title, row.proposal_name, row.subject), opportunityNumber: row.opportunity_number,
        amount: row.total_price === null ? null : Number(row.total_price), currency: row.currency,
        acceptedOn: current.acceptedOn, acceptedByName: names.get(current.acceptedBy) ?? "Responsable registrado", state,
        completed: current.rules.filter(rule => isSatisfied(current.decisions[rule.id])).length, required: current.rules.length,
        pendingRequirements: current.rules.filter(rule => !isSatisfied(current.decisions[rule.id])).map(rule => ({ label: rule.label,
          responsible: [...new Set([...rule.approverUserIds.map(id => names.get(id) ?? "Responsable por confirmar"), ...rule.approverRoles.map(role => roles[role])])].join(" o "),
          observed: current.decisions[rule.id]?.decision === "rejected" })) };
    }));
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
function project(tenantId: string, proposalId: string, policy: WinPolicyVersion, current: WinCase | null, doc: Awaited<ReturnType<typeof document>>, actor: WinActor): WinView {
  const seller = doc.proposal.created_by_user_id;
  const owns = canSeeAll(actor) || seller === actor.userId;
  const stale = current !== null && (current.fingerprint !== doc.fingerprint || doc.proposal.status !== "approved");
  const state: WinView["state"] = doc.proposal.outcome === "won" ? current?.consolidatedAt ? "consolidated" : "legacy" :
    !current ? "not_accepted" : current.cancelledAt ? "cancelled" : stale ? "stale" : isCustomerEvidencePending(current) ? "evidence_pending" :
    Object.values(current.decisions).some(d => d.decision === "rejected") ? "blocked" : "pending";
  const active = state === "pending" || state === "blocked";
  const requirements = (current?.rules ?? []).map(rule => ({ ...rule, decision: current?.decisions[rule.id] ?? null,
    waitingFor: rule.dependsOn.filter(id => !isSatisfied(current?.decisions[id])),
    canDecide: active && mayApprove(rule, actor, seller),
    canWaive: active && rule.allowWaiver && canManage(actor) && (rule.allowSelfApproval || (seller !== null && seller !== actor.userId)),
  }));
  return { tenantId, proposalId, policy, case: current, state, requirements,
    canRecordAcceptance: owns && doc.proposal.status === "approved" && !doc.proposal.outcome && ["not_accepted", "cancelled", "stale", "evidence_pending"].includes(state),
    canAttachPurchaseOrder: owns && !stale && (!doc.proposal.outcome || doc.proposal.outcome === "won") && current !== null && !current.cancelledAt && ["pending", "blocked", "evidence_pending", "consolidated"].includes(state),
    canCancel: owns && current !== null && !current.cancelledAt && !current.consolidatedAt,
    canConsolidate: owns && state === "pending" && requirements.every(r => isSatisfied(r.decision)),
  };
}
async function withPeople(tx: Tx, tenantId: string, view: WinView): Promise<WinView> {
  const ids = [...new Set([view.case?.acceptedBy, ...view.requirements.flatMap(r => [...r.approverUserIds, r.decision?.actorId])].filter((id): id is string => Boolean(id)))];
  const users = ids.length ? await tx.app_users.findMany({ where: { tenant_id: tenantId, user_id: { in: ids } }, select: { user_id: true, first_name: true, last_name: true } }) : [];
  return { ...view, people: Object.fromEntries(users.map(u => [u.user_id, `${u.first_name} ${u.last_name}`.trim() || "Responsable registrado"])) };
}
export async function getWinView(tenantId: string, proposalId: string, inputActor: WinActor): Promise<WinView> {
  return prisma.$transaction(async tx => {
    const actor = await liveActor(tx, tenantId, inputActor);
    const [policy, current, doc] = await Promise.all([readWinPolicy(tx, tenantId), readCase(tx, tenantId, proposalId), document(tx, tenantId, proposalId, actor)]);
    const [number, quote, opportunity] = await Promise.all([
      doc.formal[0] ? tx.formal_proposals.findUnique({ where: { proposal_doc_id: doc.formal[0].proposal_doc_id }, select: { proposal_number: true } }) : null,
      doc.formal[0]?.quote_id ? tx.quote.findFirst({ where: { tenantId, quote_id: doc.formal[0].quote_id }, select: { proposal_name: true, version: true } }) : null,
      doc.proposal.opportunity_id ? tx.opportunities.findFirst({ where: { tenant_id: tenantId, opportunity_id: doc.proposal.opportunity_id }, select: { title: true, opportunity_number: true } }) : null,
    ]);
    return withPeople(tx, tenantId, { ...project(tenantId, proposalId, policy, current, doc, actor),
      document: { proposalNumber: number?.proposal_number ?? null, quoteId: doc.formal[0]?.quote_id ?? null, quoteName: quote?.proposal_name ?? null, quoteVersion: quote?.version ?? null,
        projectName: approvalProjectName(opportunity?.title, quote?.proposal_name, doc.formal[0]?.subject), opportunityNumber: opportunity?.opportunity_number ?? null,
        customer: doc.formal[0]?.recipient_company ?? null, amount: doc.amount ?? (doc.items.length ? doc.items.reduce((sum, item) => sum + Number(item.subtotal_price ?? 0), 0) : null), currency: doc.currency } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
export async function saveWinPolicy(tenantId: string, inputActor: WinActor, policy: unknown, expectedRevision: number): Promise<WinPolicyVersion> {
  const parsed = winPolicySchema.parse(policy);
  return prisma.$transaction(async tx => {
    await lockWinPolicy(tx, tenantId);
    const actor = await liveActor(tx, tenantId, inputActor);
    if (!canManage(actor)) throw new WinError("Sólo owner o superadmin puede configurar las reglas", 403);
    if (parsed.procurementDraftsEnabled && !await procurementTablesReady(tx)) throw new WinError("Compras requiere completar su publicación antes de habilitar la generación de requisiciones", 503);
    const previous = await readWinPolicy(tx, tenantId);
    if (expectedRevision !== previous.revision) throw new WinError("La política cambió. Recarga antes de guardar");
    const ids = [...new Set(parsed.rules.flatMap(r => r.approverUserIds))];
    if (ids.length && await tx.app_users.count({ where: { tenant_id: tenantId, active: true, user_id: { in: ids } } }) !== ids.length) throw new WinError("Los responsables deben ser usuarios activos de esta empresa", 422);
    const noticeIds = [...new Set(parsed.reviewNoticeUserIds ?? [])];
    if (noticeIds.length && await tx.app_users.count({ where: { tenant_id: tenantId, active: true, role: "owner", user_id: { in: noticeIds } } }) !== noticeIds.length) throw new WinError("Los destinatarios de revisión interna deben ser owners activos de esta empresa", 422);
    const revision = previous.revision + 1;
    await tx.$executeRaw`INSERT INTO win_policies(tenant_id,revision,policy,updated_by) VALUES(${tenantId},${revision},${JSON.stringify(parsed)}::jsonb,${actor.userId})
      ON CONFLICT(tenant_id) DO UPDATE SET revision=EXCLUDED.revision,policy=EXCLUDED.policy,updated_by=EXCLUDED.updated_by,updated_at=now()`;
    await tx.$executeRaw`INSERT INTO win_policy_events(event_id,tenant_id,revision,policy,changed_by) VALUES(${randomUUID()},${tenantId},${revision},${JSON.stringify(parsed)}::jsonb,${actor.userId})`;
    return { ...parsed, revision };
  });
}
export type ApprovalNotice = {
  key: string; proposalId: string; proposalNumber: string; recipientCompany: string;
  projectName?: string;
  kind: "internal" | "consolidation"; requirements: string[]; href: string; requestKey: string;
};
// Pending work is the notification source: it survives sign-out and never approves anything.
// Each authenticated recipient gets only their own actionable requests in the active tenant.
export async function getApprovalNotices(tenantId: string, inputActor: WinActor): Promise<ApprovalNotice[]> {
  return prisma.$transaction(async tx => {
    const actor = await liveActor(tx, tenantId, inputActor);
    const policy = await readWinPolicy(tx, tenantId);
    const notices: ApprovalNotice[] = [];
    const isReviewRecipient = (!policy.reviewNoticeUserIds?.length || policy.reviewNoticeUserIds.includes(actor.userId))
      && (actor.userRole === "owner" || actor.isSuperAdmin);
    if (isReviewRecipient) {
      const rows = await tx.$queryRaw<{ proposal_id: string; proposal_number: string | null; recipient_company: string | null; request_event: string | null; title: string | null; subject: string | null }[]>`
        SELECT p.proposal_id,f.proposal_number,f.recipient_company,f.subject,o.title,e.event_id AS request_event FROM proposals p
        LEFT JOIN opportunities o ON o.tenant_id=p.tenant_id AND o.opportunity_id=p.opportunity_id
        LEFT JOIN LATERAL (SELECT proposal_number,recipient_company,subject FROM formal_proposals f
          WHERE f.tenant_id=p.tenant_id AND f.proposal_id=p.proposal_id ORDER BY created_at DESC,proposal_doc_id LIMIT 1) f ON true
        LEFT JOIN LATERAL (SELECT event_id FROM proposal_audit_events e WHERE e.tenant_id=p.tenant_id AND e.proposal_id=p.proposal_id
          AND e.event_type='status_change_requested' AND e.payload LIKE '%"ok":true%' AND e.payload LIKE '%"resultStatus":"in_review"%'
          ORDER BY e.created_at DESC,e.event_id DESC LIMIT 1) e ON true
        WHERE p.tenant_id=${tenantId} AND p.status='in_review' AND p.outcome IS NULL
          AND NOT EXISTS (SELECT 1 FROM proposal_approvals a WHERE a.tenant_id=p.tenant_id AND a.proposal_id=p.proposal_id
            AND a.decision='approved' AND a.approver_role IN ('owner','superadmin'))
        ORDER BY p.created_at DESC,p.proposal_id LIMIT 100`;
      notices.push(...rows.map(row => ({ key: `internal:${row.proposal_id}`, proposalId: row.proposal_id,
        proposalNumber: row.proposal_number ?? "Propuesta por revisar", recipientCompany: row.recipient_company ?? "Cliente por confirmar",
        projectName: approvalProjectName(row.title, row.subject),
        kind: "internal" as const, requestKey: row.request_event ?? `legacy:${row.proposal_id}`, requirements: ["Autorización interna del owner"], href: `/propuestas?proposalId=${encodeURIComponent(row.proposal_id)}` })));
    }
    const cases = await tx.$queryRaw<{ proposal_id: string; snapshot: WinCase; created_by_user_id: string | null; proposal_number: string | null; recipient_company: string | null; title: string | null; subject: string | null }[]>`
      SELECT c.proposal_id,c.snapshot,p.created_by_user_id,f.proposal_number,f.recipient_company,f.subject,o.title FROM win_cases c
      JOIN proposals p ON p.tenant_id=c.tenant_id AND p.proposal_id=c.proposal_id
      LEFT JOIN opportunities o ON o.tenant_id=p.tenant_id AND o.opportunity_id=p.opportunity_id
      LEFT JOIN LATERAL (SELECT proposal_number,recipient_company,subject FROM formal_proposals f
        WHERE f.tenant_id=p.tenant_id AND f.proposal_id=p.proposal_id ORDER BY created_at DESC,proposal_doc_id LIMIT 1) f ON true
      WHERE c.tenant_id=${tenantId} AND p.status='approved' AND p.outcome IS NULL
        AND c.snapshot->>'cancelledAt' IS NULL AND c.snapshot->>'consolidatedAt' IS NULL
      ORDER BY c.snapshot->>'acceptedAt' DESC,c.proposal_id LIMIT 100`;
    for (const item of cases) {
      if (isCustomerEvidencePending(item.snapshot)) continue;
      const rules = item.snapshot.rules.filter(rule => !item.snapshot.decisions[rule.id]
        && rule.dependsOn.every(id => isSatisfied(item.snapshot.decisions[id])) && mayApprove(rule, actor, item.created_by_user_id));
      if (!rules.length) continue;
      const doc = await document(tx, tenantId, item.proposal_id, actor);
      if (doc.fingerprint !== item.snapshot.fingerprint) continue;
      notices.push({ key: `consolidation:${item.proposal_id}`, proposalId: item.proposal_id, proposalNumber: item.proposal_number ?? "Propuesta aceptada",
        projectName: approvalProjectName(item.title, item.subject),
        recipientCompany: item.recipient_company ?? "Cliente por confirmar", kind: "consolidation", requirements: rules.map(r => r.label), href: `/autorizaciones/${encodeURIComponent(item.proposal_id)}`,
        requestKey: createHash("sha256").update(JSON.stringify({ acceptedAt: item.snapshot.acceptedAt,
          rules: rules.map(r => ({ id: r.id, dependencies: r.dependsOn.map(id => item.snapshot.decisions[id]?.recordedAt) })) })).digest("hex") });
    }
    return notices;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
export async function actOnWin(tenantId: string, proposalId: string, inputActor: WinActor, input: WinAction, file?: CustomerEvidenceUpload, purchaseOrderFile?: CustomerEvidenceUpload): Promise<WinView> {
  return prisma.$transaction(async tx => {
    // Same lock order as the legacy outcome writer. No external side effects in this transaction.
    await lockWinPolicy(tx, tenantId);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`business-win:${tenantId}`}, 0))::text`;
    await tx.$queryRaw`SELECT proposal_id FROM proposals WHERE tenant_id=${tenantId} AND proposal_id=${proposalId} FOR UPDATE`;
    const actor = await liveActor(tx, tenantId, inputActor);
    const doc = await document(tx, tenantId, proposalId, actor);
    const policy = await readWinPolicy(tx, tenantId);
    let current = await readCase(tx, tenantId, proposalId);
    let view = project(tenantId, proposalId, policy, current, doc, actor);
    if (input.expectedRevision !== (current?.revision ?? 0)) throw new WinError("El circuito cambió. Recarga antes de continuar");
    const now = new Date();
    if ((file?.bytes.length ?? 0) + (purchaseOrderFile?.bytes.length ?? 0) > MAX_CUSTOMER_EVIDENCE_TOTAL_BYTES) throw new WinError("Los archivos juntos deben ocupar como máximo 4 MB. Puedes agregar la PO después de registrar la aceptación.", 413);
    if (file && (input.action !== "accept" || !input.confirmation || input.confirmation.channel === "verbal")) throw new WinError("Selecciona el medio escrito al que corresponde el archivo", 422);
    if (purchaseOrderFile && !["accept", "attach-purchase-order"].includes(input.action)) throw new WinError("La PO solo puede adjuntarse a la evidencia del cliente", 422);
    if (purchaseOrderFile && !["application/pdf", "image/png", "image/jpeg"].includes(purchaseOrderFile.mimeType)) throw new WinError("Adjunta la orden de compra en PDF, PNG o JPG de hasta 3 MB", 422);
    if ((input.action === "attach-purchase-order" || (input.action === "accept" && input.purchaseOrder)) && !purchaseOrderFile) throw new WinError("Adjunta el archivo de la orden de compra", 422);
    if (purchaseOrderFile && input.action === "accept" && !input.purchaseOrder) throw new WinError("Faltan los datos de la orden de compra", 422);
    if (input.action === "accept") {
      if (!view.canRecordAcceptance) throw new WinError("La propuesta debe estar autorizada, sin desenlace y sin un circuito vigente");
      if (input.expectedPolicyRevision !== policy.revision) throw new WinError("La política cambió. Recarga antes de registrar la aceptación");
      const opportunity = doc.proposal.opportunity_id ? await tx.opportunities.findFirst({ where: { tenant_id: tenantId, opportunity_id: doc.proposal.opportunity_id }, select: { created_at: true } }) : null;
      const start = earliestCommercialStart(doc.proposal.created_at, opportunity?.created_at)!;
      if (!isValidCloseDate(input.acceptedOn, start, now, false)) throw new WinError("La aceptación debe estar entre el alta comercial y hoy", 422);
      if (await hasAnotherBusinessWin(tx, tenantId, doc.proposal)) throw new WinError("Este negocio ya tiene una propuesta ganada");
      // Completing a verbal acceptance keeps the policy already pinned to that circuit.
      const continuing = view.state === "evidence_pending" ? current : null;
      if (!continuing && policy.rules.some(r => r.minimumAmount !== null) && (doc.amount === null || !Number.isFinite(doc.amount))) throw new WinError("El importe integrado no está disponible para evaluar los umbrales");
      let rules;
      try { rules = continuing?.rules ?? applicableRules(policy, doc.amount ?? 0, doc.currency); } catch (e) { throw new WinError((e as Error).message, 422); }
      const customerEvidenceRequired = continuing ? continuing.customerEvidenceRequired === true : policy.customerEvidenceRequired === true;
      if (customerEvidenceRequired && !input.confirmation) throw new WinError("Indica el medio y quién confirmó por parte del cliente", 422);
      if ((!input.confirmation || input.confirmation.channel !== "verbal") && input.evidence.trim().length < 3 && !file && !(input.confirmation?.channel === "purchase_order" && purchaseOrderFile)) throw new WinError("Pega la confirmación escrita o adjunta el respaldo", 422);
      const email = file?.mimeType === "message/rfc822" && input.confirmation?.channel === "email" ? (await parseCustomerEmail(file.bytes)).email : undefined;
      if (input.confirmation?.emailSourceHash && input.confirmation.emailSourceHash !== email?.sha256) throw new WinError("El correo cambió. Adjunta de nuevo el archivo y revisa los datos leídos");
      // Parsed source fields are server-owned; manual corrections remain separately visible.
      const confirmation = input.confirmation ? { channel: input.confirmation.channel, confirmedBy: input.confirmation.confirmedBy, contact: input.confirmation.contact } : undefined;
      const purchaseOrder = purchaseOrderFile && input.purchaseOrder ? { ...input.purchaseOrder,
        attachment: await storeCustomerEvidence(tx, tenantId, proposalId, actor.userId, purchaseOrderFile), recordedAt: now.toISOString(), recordedBy: actor.userId } : continuing?.purchaseOrder;
      const attachment = file ? await storeCustomerEvidence(tx, tenantId, proposalId, actor.userId, file) : input.confirmation?.channel === "purchase_order" ? purchaseOrder?.attachment : undefined;
      current = { revision: (current?.revision ?? 0) + 1, policyRevision: continuing?.policyRevision ?? policy.revision, rules, fingerprint: doc.fingerprint,
        acceptedOn: input.acceptedOn, acceptedAt: now.toISOString(), acceptedBy: actor.userId, acceptanceEvidence: input.evidence,
        ...(confirmation ? { customerConfirmation: { ...confirmation, ...(attachment ? { attachment } : {}), ...(email ? { email } : {}) } } : {}),
        ...(purchaseOrder ? { purchaseOrder } : {}),
        customerEvidenceRequired, decisions: {}, consolidatedAt: null, cancelledAt: null,
        procurementDraftsEnabled: continuing ? continuing.procurementDraftsEnabled : policy.procurementDraftsEnabled === true };
    } else {
      if (!current) throw new WinError("Registra primero la aceptación");
      if (input.action === "attach-purchase-order") {
        if (!view.canAttachPurchaseOrder) throw new WinError("No puedes adjuntar una PO a esta aceptación", 403);
        const attachment = await storeCustomerEvidence(tx, tenantId, proposalId, actor.userId, purchaseOrderFile!);
        // Supplemental evidence advances concurrency without changing the closure used by Compras.
        current = { ...current, ...(current.consolidatedAt ? { consolidatedRevision: current.consolidatedRevision ?? current.revision } : {}),
          revision: current.revision + 1, purchaseOrder: { ...input.purchaseOrder, attachment, recordedAt: now.toISOString(), recordedBy: actor.userId } };
      } else if (input.action === "cancel") {
        if (!view.canCancel) throw new WinError("No puedes retirar este circuito", 403);
        current = { ...current, cancelledAt: now.toISOString(), revision: current.revision + 1 };
      } else {
        if (!["pending", "blocked"].includes(view.state)) throw new WinError("El documento cambió o el circuito ya terminó. Revisa y registra de nuevo la aceptación");
        if (input.action === "decide") {
          const rule = view.requirements.find(r => r.id === input.ruleId);
          if (!rule || !(input.decision === "waived" ? rule.canWaive : rule.canDecide)) throw new WinError("No eres responsable autorizado de este requisito", 403);
          if (rule.waitingFor.length) throw new WinError("Completa primero las autorizaciones previas");
          if (input.evidence.trim().length < minimumDecisionEvidenceLength(input.decision)) throw new WinError("Registra el motivo de la decisión", 422);
          const decisions = { ...current.decisions, [rule.id]: { decision: input.decision, actorId: actor.userId, actorRole: actor.userRole, evidence: input.evidence, recordedAt: now.toISOString() } };
          // A revised prerequisite invalidates every downstream decision transitively.
          const invalid = new Set([rule.id]);
          for (let i = 0; i < current.rules.length; i++) for (const dependent of current.rules) {
            if (dependent.id !== rule.id && dependent.dependsOn.some(id => invalid.has(id))) { invalid.add(dependent.id); delete decisions[dependent.id]; }
          }
          current = { ...current, decisions, revision: current.revision + 1 };
        } else {
          if (!view.canConsolidate) throw new WinError("Faltan autorizaciones obligatorias o existe un rechazo");
          current = { ...current, revision: current.revision + 1 };
        }
      }
    }
    // Minimal policy consolidates immediately; a multi-step circuit needs an explicit final action.
    if (input.action === "consolidate" || (input.action === "accept" && current.rules.length === 0 && !isCustomerEvidencePending(current))) {
      if (await hasAnotherBusinessWin(tx, tenantId, doc.proposal)) throw new WinError("Este negocio ya tiene una propuesta ganada");
      const consolidatedAt = now.toISOString();
      const outcomeAt = current.rules.length === 0 ? closeDateInstant(current.acceptedOn) : closeDateInstant(mexicoCalendarDate(now));
      await tx.proposals.update({ where: { proposal_id: proposalId }, data: { outcome: "won", outcome_at: outcomeAt } });
      await audit(tx, tenantId, proposalId, actor.userId, "outcome_changed", { fromOutcome: doc.proposal.outcome, toOutcome: "won", outcomeAt: outcomeAt.toISOString(),
        acceptedOn: current.acceptedOn, consolidatedAt, policyRevision: current.policyRevision, datePrecision: "day", recordedAt: consolidatedAt });
      current = { ...current, consolidatedAt, consolidatedRevision: current.revision };
      doc.proposal.outcome = "won";
    }
    await saveCase(tx, tenantId, proposalId, current, actor.userId, input.action);
    if (input.action !== "attach-purchase-order" && current.consolidatedAt && !current.cancelledAt && current.procurementDraftsEnabled && policy.procurementDraftsEnabled) {
      await prepareProcurementInTransaction(tx,await procurementBasis(tx,tenantId,current,doc),actor.userId);
    }
    view = project(tenantId, proposalId, policy, current, doc, actor);
    return withPeople(tx, tenantId, view);
  });
}

export async function getCustomerEvidenceFile(tenantId: string, proposalId: string, evidenceId: string, inputActor: WinActor) {
  return prisma.$transaction(async tx => {
    const actor = await liveActor(tx, tenantId, inputActor);
    await document(tx, tenantId, proposalId, actor);
    return readCustomerEvidence(tx, tenantId, proposalId, evidenceId);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

async function procurementBasis(tx: Tx, tenantId: string, current: WinCase, doc: Awaited<ReturnType<typeof document>>): Promise<ProcurementBasis> {
  const reason = procurementEligibility(current,doc.proposal.outcome,doc.proposal.status,doc.fingerprint);
  if (reason) throw new WinError(reason);
  const formal = doc.formal[0];
  const number = formal ? await tx.formal_proposals.findUnique({ where:{proposal_doc_id:formal.proposal_doc_id},select:{proposal_number:true} }) : null;
  try {
    return validateProcurementBasis({ schemaVersion:1,tenantId,proposalId:doc.proposal.proposal_id,
      proposalNumber:number?.proposal_number,formalDocId:formal?.proposal_doc_id,quoteId:formal?.quote_id??null,
      opportunityId:doc.proposal.opportunity_id,customer:formal?.recipient_company,subject:formal?.subject??"",
      currency:doc.currency,terms:formal?.terms_and_conditions??"",fingerprint:doc.fingerprint,
      winRevision:current.consolidatedRevision??current.revision,policyRevision:current.policyRevision,acceptedAt:current.acceptedAt,consolidatedAt:current.consolidatedAt,
      acceptedBy:current.acceptedBy,acceptanceEvidence:current.acceptanceEvidence,
      ...(current.customerConfirmation ? { customerConfirmation: current.customerConfirmation } : {}),
      approvals:current.rules.map(rule=>({ruleId:rule.id,label:rule.label,...current.decisions[rule.id]})),
      items:doc.items.map(item=>({itemId:item.item_id,itemNumber:item.item_number,sku:item.sku,description:item.description,
        quantity:Number(item.quantity),costUnit:item.cost_unit===null?null:Number(item.cost_unit),
        subtotalCost:item.subtotal_cost===null?null:Number(item.subtotal_cost),componentType:item.component_type,origin:item.origin})),
    });
  } catch(error) { throw new WinError(error instanceof Error?error.message:"Revisa las partidas antes de preparar Compras",422); }
}
async function procurementAccess(tx: Tx,tenantId:string,proposalId:string,inputActor:WinActor) {
  const actor = await liveActor(tx,tenantId,inputActor);
  const doc = await document(tx,tenantId,proposalId,actor);
  // A named approval assignment alone does not grant access to commercial costs.
  if (!canSeeAll(actor) && doc.proposal.created_by_user_id!==actor.userId) throw new WinError("Propuesta no encontrada",404);
  const [policy,current] = await Promise.all([readWinPolicy(tx,tenantId),readCase(tx,tenantId,proposalId)]);
  return {actor,doc,policy,current};
}
async function procurementProjection(tx:Tx,tenantId:string,source:Awaited<ReturnType<typeof procurementAccess>>):Promise<ProcurementView> {
  const {doc,current,policy} = source, proposalId=doc.proposal.proposal_id;
  const enabled=policy.procurementDraftsEnabled===true;
  let reason=enabled?procurementEligibility(current,doc.proposal.outcome,doc.proposal.status,doc.fingerprint):"La generación de requisiciones está desactivada para esta empresa.";
  if (!reason && current) { try { await procurementBasis(tx,tenantId,current,doc); } catch(error) { reason=(error as Error).message; } }
  const key=current?.consolidatedAt?procurementClosureKey({tenantId,proposalId,acceptedAt:current.acceptedAt,consolidatedAt:current.consolidatedAt}):null;
  const drafts=enabled?(await readProcurementDrafts(tx,tenantId,proposalId)).map(draft=>{
    const fresh=!procurementEligibility(current,doc.proposal.outcome,doc.proposal.status,doc.fingerprint)
      && key===draft.closureKey && draft.basis.fingerprint===doc.fingerprint && draft.basis.winRevision===(current?.consolidatedRevision??current?.revision);
    return {...draft,current:fresh&&draft.state==="draft",state:!fresh?"review_required" as const:draft.state,
      reason:!fresh?"El cierre o su documento cambiaron; esta requisición conserva la versión anterior.":draft.reason};
  }):[];
  return {tenantId,proposalId,enabled,canPrepare:enabled&&!reason&&!drafts.some(d=>d.closureKey===key),reason,
    winRevision:current?.consolidatedRevision??current?.revision??null,fingerprint:current?.fingerprint??null,drafts};
}
export function getProcurementView(tenantId:string,proposalId:string,actor:WinActor) {
  return prisma.$transaction(async tx=>procurementProjection(tx,tenantId,await procurementAccess(tx,tenantId,proposalId,actor)),
    {isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}
export function actOnProcurement(tenantId:string,proposalId:string,inputActor:WinActor,input:ProcurementAction) {
  return prisma.$transaction(async tx=>{
    await lockWinPolicy(tx,tenantId);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`business-win:${tenantId}`},0))::text`;
    await tx.$queryRaw`SELECT proposal_id FROM proposals WHERE tenant_id=${tenantId} AND proposal_id=${proposalId} FOR UPDATE`;
    const source=await procurementAccess(tx,tenantId,proposalId,inputActor);
    if (!source.policy.procurementDraftsEnabled) throw new WinError("Compras no está habilitado para esta empresa",403);
    if (!source.current) throw new WinError("Registra primero el cierre con sus validaciones");
    const basis=await procurementBasis(tx,tenantId,source.current,source.doc);
    if (input.action==="prepare") {
      if(input.expectedWinRevision!==basis.winRevision||input.expectedFingerprint!==basis.fingerprint) throw new WinError("El cierre cambió. Recarga antes de preparar la requisición");
      await prepareProcurementInTransaction(tx,basis,source.actor.userId);
    } else {
      const drafts=await readProcurementDrafts(tx,tenantId,proposalId),draft=drafts.find(d=>d.id===input.draftId);
      if(!draft) throw new WinError("Requisición no encontrada",404);
      if(draft.state!=="draft"||draft.basis.winRevision!==basis.winRevision||draft.basis.fingerprint!==basis.fingerprint||draft.closureKey!==procurementClosureKey(basis)) throw new WinError("Esta requisición requiere revisión del cierre");
      if(draft.revision!==input.expectedRevision) throw new WinError("La requisición cambió. Recarga antes de guardar");
      if(!await updateProcurementInTransaction(tx,draft,source.actor.userId,input.notes,input.neededOn)) throw new WinError("La requisición cambió. Recarga antes de guardar");
    }
    return procurementProjection(tx,tenantId,source);
  });
}
export function listProcurementDrafts(tenantId:string,inputActor:WinActor,offset=0) {
  return prisma.$transaction(async tx=>{
    const actor=await liveActor(tx,tenantId,inputActor),policy=await readWinPolicy(tx,tenantId);
    if(!policy.procurementDraftsEnabled) return {enabled:false,items:[],hasMore:false};
    await tx.$queryRaw`SELECT set_config('app.tenant_id',${tenantId},true)`;
    const all=canSeeAll(actor);
    const rows=await tx.$queryRaw<Array<{draft_id:string;proposal_id:string;folio:string;state:string;basis:ProcurementBasis;created_at:Date}>>`
      SELECT d.draft_id,d.proposal_id,d.folio,d.state,d.basis,d.created_at FROM procurement_drafts d
      JOIN proposals p ON p.tenant_id=d.tenant_id AND p.proposal_id=d.proposal_id
      WHERE d.tenant_id=${tenantId} AND (${all} OR p.created_by_user_id=${actor.userId})
      ORDER BY d.created_at DESC,d.draft_id DESC LIMIT 21 OFFSET ${Math.max(0,Math.min(offset,100000))}`;
    return {enabled:true,hasMore:rows.length>20,items:rows.slice(0,20).map(row=>({id:row.draft_id,proposalId:row.proposal_id,
      folio:row.folio,state:row.state,customer:row.basis.customer,proposalNumber:row.basis.proposalNumber,createdAt:row.created_at.toISOString()}))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}
