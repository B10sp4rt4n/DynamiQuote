// El regreso solo admite el listado local y sus filtros conocidos.
export function proposalListReturnTo(value?: string | null): string {
  if (
    typeof value !== "string" ||
    !value ||
    !(value === "/propuestas" || value.startsWith("/propuestas?"))
  )
    return "/propuestas";
  const source = new URL(value, "https://cotiza.invalid").searchParams;
  const result = new URLSearchParams();
  for (const key of [
    "status",
    "outcome",
    "blockedMargin",
    "sort",
    "page",
  ] as const) {
    const part = source.get(key);
    if (part && /^[a-zA-Z0-9_]+$/.test(part))
      result.set(key, part.slice(0, 30));
  }
  const search = source.get("q")?.trim().slice(0, 200);
  if (search) result.set("q", search);
  return result.size ? `/propuestas?${result}` : "/propuestas";
}

export function proposalWorkspaceHref(
  proposalId: string,
  returnTo: string,
  editing = false,
): string {
  const query = new URLSearchParams({
    returnTo: proposalListReturnTo(returnTo),
  });
  return `/propuestas/${encodeURIComponent(proposalId)}${editing ? "/editar" : ""}?${query}`;
}

export function proposalListPage(value?: string | null): number {
  return value && /^\d+$/.test(value)
    ? Math.min(10000, Math.max(1, Number(value)))
    : 1;
}
