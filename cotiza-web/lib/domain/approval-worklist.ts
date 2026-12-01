import type { WinView } from "./won-consolidation";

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
  state: WinView["state"];
  completed: number;
  required: number;
  pendingRequirements: Array<{ label: string; responsible: string; observed: boolean }>;
};

export function approvalProjectName(...candidates: Array<string | null | undefined>) {
  return candidates.map(value => value?.trim()).find(value => value && !["propuesta comercial", "sin propuesta", "cotización sin nombre"].includes(value.toLocaleLowerCase("es-MX"))) || "Proyecto sin nombre";
}

export const APPROVAL_CASE_STATES: Record<WinView["state"], { label: string; next: string; tone: string }> = {
  pending: { label: "Validación pendiente", next: "Faltan las autorizaciones indicadas abajo.", tone: "border-amber-300 bg-amber-50 text-amber-950" },
  blocked: { label: "Con observaciones", next: "Resolver las observaciones antes de consolidar.", tone: "border-rose-300 bg-rose-50 text-rose-950" },
  stale: { label: "Revisar aceptación", next: "La propuesta cambió: hay que registrar de nuevo la aceptación.", tone: "border-rose-300 bg-rose-50 text-rose-950" },
  evidence_pending: { label: "Respaldo escrito pendiente", next: "Adjuntar o registrar la confirmación escrita del cliente.", tone: "border-amber-300 bg-amber-50 text-amber-950" },
  consolidated: { label: "Ganada consolidada", next: "Las validaciones están completas.", tone: "border-emerald-300 bg-emerald-50 text-emerald-950" },
  legacy: { label: "Ganada histórica", next: "Cierre anterior al circuito de validación.", tone: "border-zinc-300 bg-zinc-100 text-zinc-800" },
  cancelled: { label: "Aceptación retirada", next: "Conservada en el historial; no es una validación pendiente.", tone: "border-zinc-300 bg-zinc-100 text-zinc-800" },
  not_accepted: { label: "Sin aceptación", next: "Registrar la aceptación del cliente.", tone: "border-zinc-300 bg-zinc-100 text-zinc-800" },
};

export function isApprovalHistory(item: ApprovalCaseSummary) {
  return ["cancelled", "consolidated", "legacy"].includes(item.state);
}
