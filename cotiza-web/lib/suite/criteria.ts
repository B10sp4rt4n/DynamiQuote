import criteria from "./criteria.json";

export type FiscalObservation = keyof typeof criteria.fiscal_observations;

/** Callers must scope every observation to the same company and exact UUID. */
export function fiscalObservation(value: unknown): FiscalObservation {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  for (const [code, definition] of Object.entries(criteria.fiscal_observations)) {
    if ((definition.aliases as string[]).includes(normalized)) return code as FiscalObservation;
  }
  return "unknown";
}

/** A source observation neither chooses the latest source nor certifies current SAT status. */
export function reconcileFiscalObservations(...values: unknown[]) {
  const states = values.map(fiscalObservation);
  const priority: FiscalObservation[] = ["cancelled", "active", "not_located", "unavailable"];
  const state = priority.find(code => states.includes(code)) ?? "unknown";
  const cancelled = states.includes("cancelled");
  return { state, label: criteria.fiscal_observations[state].label, cancelled,
    review: cancelled && states.includes("active") };
}
