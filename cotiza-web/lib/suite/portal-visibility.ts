import type { PortalOperation } from "./portal-types";

export const portalViews = [
  { value: "activas", label: "Activas" },
  { value: "historial", label: "Descartadas / Historial" },
  { value: "todas", label: "Todas" },
] as const;
export type PortalView = typeof portalViews[number]["value"];

export function portalView(value: unknown): PortalView {
  return portalViews.some(view => view.value === value) ? value as PortalView : "activas";
}

export function commercialClosure(operation: Pick<PortalOperation, "outcome" | "commercialStatus">) {
  const outcome = operation.outcome?.trim().toLowerCase();
  if (outcome === "discarded" || operation.commercialStatus.trim().toLowerCase() === "discarded") return "Descartada";
  if (outcome === "lost") return "Perdida";
  return null;
}

export function isActiveOperation(operation: PortalOperation) {
  // Fiscal evidence never becomes a payment/balance conclusion. Keep documents
  // and uncertain fiscal acts for review even when commercial work has closed.
  return operation.fiscalAttention !== "none" || (!commercialClosure(operation) && !operation.cancelled);
}

export function portalOperations(operations: PortalOperation[], view: PortalView) {
  if (view === "todas") return operations;
  return operations.filter(operation => view === "activas" ? isActiveOperation(operation)
    : Boolean(commercialClosure(operation)) || operation.cancelled);
}

export function portalSelection(operations: PortalOperation[], view: PortalView, requested: unknown) {
  // Refreshing a discarded operation must not silently open a different one.
  if (requested !== undefined) return typeof requested === "string" ? requested : null;
  return portalOperations(operations, view)[0]?.id ?? null;
}
