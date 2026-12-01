import type { WinView } from "./won-consolidation";

export type AuthorizationState = WinView["state"] | "internal_pending" | "internal_approved" | "internal_rejected" | "internal_correction" | "internal_withdrawn" | "internal_followup";
export type AuthorizationDecision = { id: string; label: string; decision: "approved" | "rejected" | "waived" | "overridden"; actorName: string; recordedAt: string; reason: string; current: boolean };
export type ApprovalPerspective = "sent" | "received";
export type ApprovalAudience = "personal" | "company";

export type ApprovalCaseSummary = {
  proposalId: string;
  proposalNumber: string | null;
  customer: string | null;
  projectName: string;
  opportunityNumber: string | null;
  amount: number | null;
  currency: string | null;
  acceptedOn: string;
  acceptedByName: string;
  state: AuthorizationState;
  phase?: "internal" | "consolidation";
  sentByMe?: boolean;
  receivedByMe?: boolean;
  requestedAt?: string | null;
  requesterName?: string;
  decisions?: AuthorizationDecision[];
  completed: number;
  required: number;
  pendingRequirements: Array<{ label: string; responsible: string; observed: boolean }>;
};

export function approvalProjectName(...candidates: Array<string | null | undefined>) {
  return candidates.map(value => value?.trim()).find(value => value && !["propuesta comercial", "sin propuesta", "cotización sin nombre"].includes(value.toLocaleLowerCase("es-MX"))) || "Proyecto sin nombre";
}

export const APPROVAL_CASE_STATES: Record<AuthorizationState, { label: string; next: string; tone: string }> = {
  pending: { label: "Validación pendiente", next: "Faltan las autorizaciones indicadas abajo.", tone: "border-amber-300 bg-amber-50 text-amber-950" },
  blocked: { label: "Validación rechazada", next: "Resolver el motivo del rechazo antes de continuar con las validaciones.", tone: "border-rose-300 bg-rose-50 text-rose-950" },
  stale: { label: "Revisar aceptación", next: "La propuesta cambió: hay que registrar de nuevo la aceptación.", tone: "border-rose-300 bg-rose-50 text-rose-950" },
  evidence_pending: { label: "Respaldo escrito pendiente", next: "Adjuntar o registrar la confirmación escrita del cliente.", tone: "border-amber-300 bg-amber-50 text-amber-950" },
  consolidated: { label: "Ganada consolidada", next: "Las validaciones están completas.", tone: "border-emerald-300 bg-emerald-50 text-emerald-950" },
  legacy: { label: "Ganada histórica", next: "Cierre anterior al circuito de validación.", tone: "border-zinc-300 bg-zinc-100 text-zinc-800" },
  cancelled: { label: "Aceptación retirada", next: "Conservada en el historial; no es una validación pendiente.", tone: "border-zinc-300 bg-zinc-100 text-zinc-800" },
  not_accepted: { label: "Sin aceptación", next: "Registrar la aceptación del cliente.", tone: "border-zinc-300 bg-zinc-100 text-zinc-800" },
  internal_pending: { label: "En autorización interna", next: "Esperando la decisión de los responsables indicados.", tone: "border-amber-300 bg-amber-50 text-amber-950" },
  internal_approved: { label: "Autorizada internamente", next: "La aprobación interna está completa. La aceptación del cliente y el cierre se registran por separado.", tone: "border-emerald-300 bg-emerald-50 text-emerald-950" },
  internal_rejected: { label: "Rechazada internamente", next: "Revisar el motivo, corregir la propuesta y volver a solicitar autorización cuando corresponda.", tone: "border-rose-300 bg-rose-50 text-rose-950" },
  internal_correction: { label: "Corrección pendiente", next: "La propuesta volvió a edición. Falta solicitar su autorización de nuevo.", tone: "border-amber-300 bg-amber-50 text-amber-950" },
  internal_withdrawn: { label: "Solicitud cerrada", next: "El seguimiento comercial de esta propuesta terminó. Se conserva el historial de decisiones.", tone: "border-zinc-300 bg-zinc-100 text-zinc-800" },
  internal_followup: { label: "Seguimiento pendiente", next: "Consultar la propuesta; su estado actual todavía no acredita una autorización final.", tone: "border-amber-300 bg-amber-50 text-amber-950" },
};

export function isApprovalHistory(item: ApprovalCaseSummary) {
  return ["cancelled", "consolidated", "legacy", "internal_approved", "internal_withdrawn"].includes(item.state);
}
export function isApprovalRejected(item: ApprovalCaseSummary) { return item.state === "blocked" || item.state === "internal_rejected"; }
export function isApprovalAuthorized(item: ApprovalCaseSummary) { return ["internal_approved", "consolidated", "legacy"].includes(item.state) || (item.state === "pending" && item.completed === item.required); }
export function isApprovalPending(item: ApprovalCaseSummary) { return !isApprovalHistory(item) && !isApprovalRejected(item) && !isApprovalAuthorized(item); }
export function approvalTimestamp(value: string | null | undefined) {
  const date = new Date(value || "");
  return Number.isNaN(date.getTime()) ? "Fecha no registrada" : date.toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short", hourCycle: "h23", timeZone: "America/Mexico_City" });
}
export function approvalMatchesPerspective(item: ApprovalCaseSummary, perspective: ApprovalPerspective, audience: ApprovalAudience) {
  return audience === "company" || (perspective === "sent" ? item.sentByMe === true : item.receivedByMe === true);
}
