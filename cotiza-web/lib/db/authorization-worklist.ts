import "server-only";
import { prisma } from "./prisma";
import { getLiveApprovalActor, getWinPolicy, listWinCases } from "./won-consolidation";
import { getMarginPolicyByTenant } from "./margin-policies";
import { approvalProjectName, type AuthorizationDecision } from "@/lib/domain/approval-worklist";
import type { WinActor } from "@/lib/domain/won-consolidation";

type InternalRow = { proposal_id: string; status: string; outcome: string | null; created_by_user_id: string | null; proposal_number: string | null; recipient_company: string | null;
  title: string | null; subject: string | null; proposal_name: string | null; opportunity_number: string | null; currency: string | null; amount: unknown;
  requested_at: Date | null; request_payload: string | null };
type RawDecision = { proposalId: string; id: string; actorId: string; label: string; decision: AuthorizationDecision["decision"]; recordedAt: string; reason: string; current: boolean };
function record(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function payload(value: string | null) { try { return record(JSON.parse(value || "{}")); } catch { return {}; } }
function string(value: unknown) { return typeof value === "string" ? value : ""; }
function decision(value: unknown): AuthorizationDecision["decision"] | null { return ["approved", "rejected", "waived", "overridden"].includes(String(value)) ? value as AuthorizationDecision["decision"] : null; }

export async function listAuthorizationWorklist(tenantId: string, inputActor: WinActor) {
  const actor = await getLiveApprovalActor(tenantId, inputActor);
  const canSeeCompany = actor.isSuperAdmin || actor.userRole === "owner" || actor.userRole === "admin";
  const [wins, policy, margin, rows] = await Promise.all([
    listWinCases(tenantId, actor), getWinPolicy(tenantId), getMarginPolicyByTenant(tenantId),
    prisma.$queryRaw<InternalRow[]>`SELECT p.proposal_id,p.status,p.outcome,p.created_by_user_id,f.proposal_number,f.recipient_company,f.subject,q.proposal_name,
      o.title,o.opportunity_number,f.currency,COALESCE(n.total_price,i.subtotal) AS amount,e.created_at AS requested_at,e.payload AS request_payload
      FROM proposals p
      LEFT JOIN LATERAL (SELECT proposal_number,recipient_company,subject,currency,quote_id FROM formal_proposals f
        WHERE f.tenant_id=p.tenant_id AND f.proposal_id=p.proposal_id ORDER BY created_at DESC,proposal_doc_id LIMIT 1) f ON true
      LEFT JOIN quotes q ON q.tenant_id=p.tenant_id AND q.quote_id=f.quote_id
      LEFT JOIN opportunities o ON o.tenant_id=p.tenant_id AND o.opportunity_id=p.opportunity_id
      LEFT JOIN proposal_integrated_node n ON n.tenant_id=p.tenant_id AND n.proposal_id=p.proposal_id
      LEFT JOIN LATERAL (SELECT SUM(subtotal_price) AS subtotal FROM proposal_items i
        WHERE i.tenant_id=p.tenant_id AND i.proposal_id=p.proposal_id AND i.status<>'deleted') i ON true
      LEFT JOIN LATERAL (SELECT created_at,payload FROM proposal_audit_events e WHERE e.tenant_id=p.tenant_id AND e.proposal_id=p.proposal_id
        AND e.event_type='status_change_requested' AND e.payload LIKE '%"ok":true%' AND e.payload LIKE '%"resultStatus":"in_review"%'
        ORDER BY created_at DESC,event_id DESC LIMIT 1) e ON true
      WHERE p.tenant_id=${tenantId} AND (p.status IN ('in_review','rejected') OR e.created_at IS NOT NULL
        OR EXISTS(SELECT 1 FROM proposal_approvals a WHERE a.tenant_id=p.tenant_id AND a.proposal_id=p.proposal_id)
        OR EXISTS(SELECT 1 FROM proposal_audit_events a WHERE a.tenant_id=p.tenant_id AND a.proposal_id=p.proposal_id AND a.event_type='internal_approval_decision'))
      ORDER BY e.created_at DESC NULLS LAST,p.created_at DESC,p.proposal_id`,
  ]);
  const candidates = [...new Set([...wins.map(item => item.proposalId), ...rows.map(item => item.proposal_id)])];
  const approvals = candidates.length ? await prisma.proposal_approvals.findMany({ where: { tenant_id: tenantId, proposal_id: { in: candidates } }, orderBy: [{ created_at: "desc" }, { approval_id: "desc" }] }) : [];
  const reviewRecipient = (actor.userRole === "owner" || actor.isSuperAdmin) && (!policy.reviewNoticeUserIds?.length || policy.reviewNoticeUserIds.includes(actor.userId));
  const visible = rows.filter(row => canSeeCompany || row.created_by_user_id === actor.userId || payload(row.request_payload).actorUserId === actor.userId
    || reviewRecipient || (margin.requireObserverApproval && actor.isSuperAdmin) || approvals.some(item => item.proposal_id === row.proposal_id && item.approver_user_id === actor.userId));
  const ids = [...new Set([...wins.map(item => item.proposalId), ...visible.map(row => row.proposal_id)])];
  const events = ids.length ? await prisma.proposal_audit_events.findMany({ where: { tenant_id: tenantId, proposal_id: { in: ids }, event_type: { in: ["win_consolidation", "internal_approval_decision"] } }, orderBy: [{ created_at: "desc" }, { event_id: "desc" }] }) : [];
  const raw: RawDecision[] = [];
  for (const item of approvals.filter(item => ids.includes(item.proposal_id))) {
    const kind = decision(item.decision); if (!kind) continue;
    raw.push({ proposalId: item.proposal_id, id: `internal:${item.approval_id}`, actorId: item.approver_user_id,
      label: "Autorización interna", decision: kind, recordedAt: item.created_at.toISOString(), reason: item.reason || "Sin motivo registrado", current: true });
  }
  for (const event of events) {
    const data = payload(event.payload);
    if (event.event_type === "internal_approval_decision") {
      const kind = decision(data.decision); if (!kind) continue;
      raw.push({ proposalId: event.proposal_id, id: `internal:${string(data.approvalId) || event.event_id}`, actorId: string(data.actorUserId), label: "Autorización interna",
        decision: kind, recordedAt: event.created_at.toISOString(), reason: string(data.reason) || "Sin motivo registrado", current: false });
    } else {
      const snapshot = record(data.snapshot), decisions = record(snapshot.decisions), rules = Array.isArray(snapshot.rules) ? snapshot.rules.map(record) : [];
      for (const rule of rules) {
        const value = record(decisions[string(rule.id)]), kind = decision(value.decision);
        if (!kind || !string(value.recordedAt)) continue;
        raw.push({ proposalId: event.proposal_id, id: `${string(snapshot.acceptedAt)}:${string(rule.id)}:${string(value.actorId)}:${kind}:${string(value.recordedAt)}`, actorId: string(value.actorId), label: string(rule.label),
          decision: kind, recordedAt: string(value.recordedAt), reason: string(value.evidence) || (kind === "approved" ? "Sin comentarios" : "Sin motivo registrado"), current: false });
      }
    }
  }
  const userIds = [...new Set([...visible.flatMap(row => [row.created_by_user_id, string(payload(row.request_payload).actorUserId)]), ...policy.reviewNoticeUserIds ?? [], ...raw.map(item => item.actorId)].filter((id): id is string => Boolean(id)))];
  const users = userIds.length ? await prisma.app_users.findMany({ where: { tenant_id: tenantId, user_id: { in: userIds } }, select: { user_id: true, first_name: true, last_name: true } }) : [];
  const names = new Map(users.map(user => [user.user_id, `${user.first_name} ${user.last_name}`.trim() || "Responsable registrado"]));
  const entries = new Map(wins.map(item => [item.proposalId, item]));
  for (const row of visible) {
    if (entries.has(row.proposal_id) && !["in_review", "rejected", "draft"].includes(row.status)) continue;
    const current = approvals.filter(item => item.proposal_id === row.proposal_id);
    const ownerOk = current.some(item => item.decision === "approved" && ["owner", "superadmin"].includes(item.approver_role));
    const observerOk = current.some(item => item.decision === "approved" && item.approver_role === "superadmin");
    const sender = string(payload(row.request_payload).actorUserId) || row.created_by_user_id;
    const ownerNames = policy.reviewNoticeUserIds?.length ? policy.reviewNoticeUserIds.map(id => names.get(id) ?? "Responsable por confirmar").join(" o ") : "Propietario de la empresa";
    entries.set(row.proposal_id, { proposalId: row.proposal_id, proposalNumber: row.proposal_number, customer: row.recipient_company,
      projectName: approvalProjectName(row.title, row.proposal_name, row.subject), opportunityNumber: row.opportunity_number,
      amount: row.amount === null ? null : Number(row.amount), currency: row.currency, acceptedOn: "", acceptedByName: "No aplica: aprobación interna",
      phase: "internal", requestedAt: row.requested_at?.toISOString() ?? null, requesterName: sender ? names.get(sender) ?? "Solicitante registrado" : "Solicitante por confirmar",
      sentByMe: row.created_by_user_id === actor.userId || sender === actor.userId,
      receivedByMe: (row.status === "in_review" && (reviewRecipient || (margin.requireObserverApproval && actor.isSuperAdmin))) || raw.some(item => item.proposalId === row.proposal_id && item.actorId === actor.userId),
      state: ["discarded", "lost"].includes(row.outcome ?? "") || row.status === "expired" ? "internal_withdrawn" : row.status === "rejected" ? "internal_rejected" : row.status === "in_review" ? "internal_pending" : row.status === "draft" ? "internal_correction" : row.status === "approved" ? "internal_approved" : "internal_followup",
      completed: Number(ownerOk) + Number(margin.requireObserverApproval && observerOk), required: margin.requireObserverApproval ? 2 : 1,
      pendingRequirements: row.status === "approved" ? [] : [
        ...(!ownerOk ? [{ label: "Autorización interna del owner", responsible: ownerNames, observed: row.status === "rejected" }] : []),
        ...(margin.requireObserverApproval && !observerOk ? [{ label: "Autorización del observador", responsible: "Superadministrador", observed: false }] : []),
      ], decisions: [],
    });
  }
  for (const item of entries.values()) {
    item.receivedByMe = item.receivedByMe || raw.some(value => value.proposalId === item.proposalId && value.actorId === actor.userId);
    const merged = new Map((item.decisions ?? []).map(value => [value.id, value]));
    for (const value of raw.filter(value => value.proposalId === item.proposalId)) if (!merged.has(value.id)) merged.set(value.id, {
      id: value.id, label: value.label, decision: value.decision, actorName: names.get(value.actorId) ?? "Responsable registrado", recordedAt: value.recordedAt,
      reason: value.reason, current: item.phase === "internal" && value.current,
    });
    item.decisions = [...merged.values()].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }
  return { cases: [...entries.values()].sort((a, b) => (b.requestedAt ?? "").localeCompare(a.requestedAt ?? "") || a.proposalId.localeCompare(b.proposalId)), canSeeCompany };
}
