"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { ProposalListCounts, ProposalSummary } from "@/lib/db/proposals";
import {
  normalizeBlockedMarginFilter,
  normalizeProposalOutcomeFilter,
  normalizeProposalSort,
  normalizeProposalStatusFilter,
} from "@/lib/domain/proposal-list-state";
import {
  proposalListPage,
  proposalListReturnTo,
  proposalWorkspaceHref,
} from "@/lib/domain/proposal-navigation";

const statuses = {
  draft: "Borrador",
  sent: "Autorización por verificar",
  in_review: "En revisión",
  approved: "Autorizada",
  rejected: "Rechazada",
  expired: "Vencida",
};
const tones = {
  draft: "bg-zinc-100 text-zinc-800",
  sent: "bg-blue-50 text-blue-900",
  in_review: "bg-amber-50 text-amber-950",
  approved: "bg-emerald-50 text-emerald-900",
  rejected: "bg-rose-50 text-rose-900",
  expired: "bg-zinc-200 text-zinc-800",
};
const outcomes = { won: "Ganada", lost: "Perdida", discarded: "Descartada" };
const fieldClass =
  "min-h-11 w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-950 focus-visible:outline-2 focus-visible:outline-blue-700";

export function ProposalList({
  proposals,
  counts,
  hasMore,
  tenantName,
  scopeKey,
}: {
  proposals: ProposalSummary[];
  counts: ProposalListCounts;
  hasMore: boolean;
  tenantName: string;
  scopeKey: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const search = params.get("q") ?? "";
  const status = normalizeProposalStatusFilter(params.get("status"));
  const outcome = normalizeProposalOutcomeFilter(params.get("outcome"));
  const blocked = normalizeBlockedMarginFilter(params.get("blockedMargin"));
  const sort = normalizeProposalSort(params.get("sort"));
  const page = proposalListPage(params.get("page"));
  const returnTo = proposalListReturnTo(`/propuestas?${params}`);
  const storageKey = `proposal-list-scroll:${scopeKey}`;

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(storageKey);
      if (!stored) return;
      const position = JSON.parse(stored) as { href: string; y: number };
      if (position.href !== returnTo || !Number.isFinite(position.y)) return;
      const frame = requestAnimationFrame(() => {
        window.scrollTo(0, position.y);
        sessionStorage.removeItem(storageKey);
      });
      return () => cancelAnimationFrame(frame);
    } catch {
      /* El listado funciona también si el almacenamiento está deshabilitado. */
    }
  }, [returnTo, storageKey]);

  function rememberPosition() {
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ href: returnTo, y: window.scrollY }),
      );
    } catch {
      /* optional */
    }
  }
  function navigate(key: string, value: string, keepPage = false) {
    const next = new URLSearchParams(params.toString());
    next.delete("proposalId");
    if (value && value !== "all" && !(key === "sort" && value === "date_desc"))
      next.set(key, value);
    else next.delete(key);
    if (!keepPage) next.delete("page");
    const href = proposalListReturnTo(`/propuestas?${next}`);
    startTransition(() => router.replace(href, { scroll: false }));
  }
  function find(event: FormEvent) {
    event.preventDefault();
    navigate(
      "q",
      String(
        new FormData(event.currentTarget as HTMLFormElement).get("q") ?? "",
      )
        .trim()
        .slice(0, 200),
    );
  }
  const items = useMemo(
    () =>
      [...proposals].sort((a, b) => {
        if (sort === "client_asc")
          return (a.formal?.recipientCompany ?? "").localeCompare(
            b.formal?.recipientCompany ?? "",
            "es-MX",
          );
        if (sort === "status_asc")
          return statuses[a.status].localeCompare(statuses[b.status], "es-MX");
        const delta =
          Date.parse(a.formal?.issuedDate ?? a.createdAt) -
          Date.parse(b.formal?.issuedDate ?? b.createdAt);
        return sort === "date_asc" ? delta : -delta;
      }),
    [proposals, sort],
  );

  return (
    <section
      className="min-w-0 space-y-5"
      aria-label="Listado de propuestas"
      aria-busy={pending}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-zinc-600">Empresa: {tenantName}</p>
          <h1 className="mt-1 text-3xl font-semibold text-zinc-950">
            Propuestas
          </h1>
          <p className="mt-2 text-sm text-zinc-700">
            Encuentra el negocio y abre su expediente para revisarlo o editarlo.
          </p>
        </div>
        <Link
          className="min-h-11 rounded-lg border border-zinc-300 bg-white px-4 py-3 text-sm font-semibold text-zinc-800"
          href="/propuestas/kpis"
        >
          Ver indicadores
        </Link>
      </header>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            { label: "En seguimiento", value: "all", count: counts.all },
            { label: "Borradores", value: "draft", count: counts.draft },
            {
              label: "En revisión",
              value: "in_review",
              count: counts.in_review,
            },
            { label: "Autorizadas", value: "approved", count: counts.approved },
          ] as const
        ).map((card) => (
          <button
            key={card.value}
            type="button"
            aria-pressed={status === card.value}
            onClick={() => navigate("status", card.value)}
            className="rounded-xl border border-zinc-300 bg-white p-3 text-left text-zinc-900 hover:border-blue-600 aria-pressed:border-blue-700 aria-pressed:bg-blue-50"
          >
            <span className="block text-sm font-medium">{card.label}</span>
            <strong className="mt-1 block text-2xl">{card.count ?? 0}</strong>
          </button>
        ))}
      </div>
      <div className="space-y-4 rounded-xl border border-zinc-300 bg-white p-4">
        <form onSubmit={find} className="flex gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Buscar propuestas</span>
            <input
              className={fieldClass}
              type="search"
              maxLength={200}
              key={search}
              name="q"
              defaultValue={search}
              placeholder="Buscar por folio, cuenta, asunto o vendedor"
            />
          </label>
          <button
            className="rounded-lg bg-blue-800 px-5 py-2 font-semibold text-white"
            type="submit"
          >
            Buscar
          </button>
        </form>
        <button
          type="button"
          className="min-h-11 rounded-lg border border-zinc-300 px-4 py-2 font-semibold text-zinc-800 sm:hidden"
          aria-expanded={filtersOpen}
          aria-controls="proposal-filters"
          onClick={() => setFiltersOpen((value) => !value)}
        >
          Filtros y orden
        </button>
        <div
          id="proposal-filters"
          className={`${filtersOpen ? "grid" : "hidden"} gap-3 sm:grid sm:grid-cols-2 xl:grid-cols-4`}
        >
          <label className="grid gap-1 text-sm font-medium text-zinc-800">
            Autorización interna
            <select
              className={fieldClass}
              value={status}
              onChange={(e) => navigate("status", e.target.value)}
            >
              <option value="all">Todas</option>
              {Object.entries(statuses).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium text-zinc-800">
            Resultado comercial
            <select
              className={fieldClass}
              value={outcome}
              onChange={(e) => navigate("outcome", e.target.value)}
            >
              <option value="all">En seguimiento (sin descartadas)</option>
              <option value="won">Ganadas ({counts.won ?? 0})</option>
              <option value="lost">Perdidas ({counts.lost ?? 0})</option>
              <option value="discarded">
                Descartadas ({counts.discarded ?? 0})
              </option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium text-zinc-800">
            Margen
            <select
              className={fieldClass}
              value={blocked ? "1" : ""}
              onChange={(e) => navigate("blockedMargin", e.target.value)}
            >
              <option value="">Todas</option>
              <option value="1">
                Bloqueadas por margen ({counts.blocked_margin ?? 0})
              </option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium text-zinc-800">
            Orden de esta página
            <select
              className={fieldClass}
              value={sort}
              onChange={(e) => navigate("sort", e.target.value, true)}
            >
              <option value="date_desc">Más recientes</option>
              <option value="date_asc">Más antiguas</option>
              <option value="client_asc">Cuenta A–Z</option>
              <option value="status_asc">Autorización A–Z</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p className="text-zinc-600">
            {search
              ? "La búsqueda incluye todas las autorizaciones y resultados, también las descartadas."
              : "Combina autorización, resultado y margen para encontrar las propuestas."}
          </p>
          <button
            type="button"
            className="min-h-11 font-semibold text-blue-800 underline"
            onClick={() =>
              startTransition(() =>
                router.replace("/propuestas", { scroll: false }),
              )
            }
          >
            Limpiar filtros
          </button>
        </div>
      </div>
      {pending ? (
        <p role="status" className="text-sm font-medium text-blue-900">
          Actualizando propuestas…
        </p>
      ) : null}
      <div className="grid gap-3 md:hidden" aria-label="Propuestas en tarjetas">
        {items.map((item) => (
          <article
            key={item.proposalId}
            className={`rounded-xl border border-zinc-300 p-4 ${item.outcome === "discarded" ? "bg-zinc-100" : "bg-white"}`}
          >
            <Link
              className="font-semibold text-blue-800 underline underline-offset-4"
              onClick={rememberPosition}
              href={proposalWorkspaceHref(item.proposalId, returnTo)}
            >
              {item.formal?.proposalNumber ?? "Sin folio"}
            </Link>
            <h2 className="mt-2 font-semibold leading-6 text-zinc-950">
              {item.formal?.subject?.trim() || "Sin asunto registrado"}
            </h2>
            <p className="mt-1 text-sm font-medium text-zinc-700">
              {item.formal?.recipientCompany || "Cuenta por confirmar"}
            </p>
            <p className="mt-3 text-lg font-semibold text-zinc-950">
              {item.totalPrice == null
                ? "Importe por confirmar"
                : new Intl.NumberFormat("es-MX", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }).format(item.totalPrice)}{" "}
              <span className="text-sm">
                {item.formal?.currency || "Moneda por confirmar"}
              </span>
            </p>
            <dl className="mt-3 grid gap-3 border-t border-zinc-200 pt-3 text-sm">
              <div>
                <dt className="text-xs text-zinc-600">Autorización interna</dt>
                <dd className="mt-1 font-medium text-zinc-900">
                  {statuses[item.status]}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-600">Resultado comercial</dt>
                <dd className="mt-1 font-medium text-zinc-900">
                  {item.outcome
                    ? outcomes[item.outcome]
                    : "Sin cierre registrado"}
                </dd>
              </div>
            </dl>
          </article>
        ))}
        {!items.length ? (
          <p className="rounded-xl border border-zinc-300 bg-white p-6 text-sm text-zinc-700">
            No hay propuestas para esta búsqueda. Ajusta o limpia los filtros.
          </p>
        ) : null}
        <p className="text-xs text-zinc-600">Importes antes de impuestos.</p>
      </div>
      <div className="hidden overflow-x-auto rounded-xl border border-zinc-300 bg-white md:block">
        <table className="w-full min-w-[900px] text-left text-sm">
          <caption className="border-b border-zinc-200 px-4 py-3 text-left text-zinc-700">
            Página {page} · {items.length} propuestas · Importes antes de
            impuestos
          </caption>
          <thead className="border-b border-zinc-300 bg-zinc-100 text-zinc-800">
            <tr>
              {[
                "Propuesta y proyecto",
                "Cuenta",
                "Importe",
                "Autorización interna",
                "Resultado comercial",
                "Emisión / vigencia",
              ].map((label) => (
                <th key={label} className="px-4 py-3 font-semibold">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200">
            {items.map((item) => (
              <tr
                key={item.proposalId}
                className={
                  item.outcome === "discarded"
                    ? "bg-zinc-100 text-zinc-700"
                    : "text-zinc-900 hover:bg-blue-50/40"
                }
              >
                <td className="max-w-sm px-4 py-4">
                  <Link
                    onClick={rememberPosition}
                    href={proposalWorkspaceHref(item.proposalId, returnTo)}
                    className="font-semibold text-blue-800 underline underline-offset-4"
                  >
                    {item.formal?.proposalNumber ?? "Sin folio"}
                  </Link>
                  <p className="mt-1 font-semibold leading-6">
                    {item.formal?.subject?.trim() || "Sin asunto registrado"}
                  </p>
                  <p className="mt-1 text-xs text-zinc-600">
                    {item.formal?.issuerContactName || "Vendedor sin asignar"}
                  </p>
                </td>
                <td className="max-w-[14rem] px-4 py-4 font-medium">
                  {item.formal?.recipientCompany || "Cuenta por confirmar"}
                </td>
                <td className="whitespace-nowrap px-4 py-4 font-semibold">
                  {item.totalPrice == null
                    ? "Por confirmar"
                    : new Intl.NumberFormat("es-MX", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      }).format(item.totalPrice)}
                  <span className="mt-1 block text-xs font-medium text-zinc-600">
                    {item.formal?.currency || "Moneda por confirmar"}
                  </span>
                </td>
                <td className="px-4 py-4">
                  <span
                    className={`inline-block rounded-full px-2.5 py-1 font-medium ${tones[item.status]}`}
                  >
                    {statuses[item.status]}
                  </span>
                  {item.status !== "approved" &&
                  item.marginEvaluation &&
                  !item.marginEvaluation.canAuthorizeFinal ? (
                    <p className="mt-2 font-medium text-rose-800">
                      Bloqueada por margen
                    </p>
                  ) : null}
                  <p className="mt-2 text-xs text-zinc-600">
                    {item.formal?.sentAt
                      ? "Envío del PDF registrado"
                      : "Sin envío registrado"}
                  </p>
                </td>
                <td className="px-4 py-4 font-medium">
                  {item.outcome
                    ? outcomes[item.outcome]
                    : "Sin cierre registrado"}
                </td>
                <td className="whitespace-nowrap px-4 py-4 text-zinc-700">
                  {date(item.formal?.issuedDate ?? item.createdAt)}
                  <span className="mt-1 block text-xs">
                    Vence: {date(item.formal?.validUntil)}
                  </span>
                </td>
              </tr>
            ))}
            {!items.length ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-12 text-center text-zinc-700"
                >
                  No hay propuestas para esta búsqueda. Ajusta o limpia los
                  filtros.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <nav
        aria-label="Paginación de propuestas"
        className="flex items-center justify-between gap-3"
      >
        <button
          type="button"
          disabled={pending || page === 1}
          onClick={() => navigate("page", String(page - 1), true)}
          className="min-h-11 rounded-lg border border-zinc-300 bg-white px-4 py-2 font-medium text-zinc-800 disabled:opacity-50"
        >
          Anterior
        </button>
        <span className="text-sm text-zinc-700">Página {page}</span>
        <button
          type="button"
          disabled={pending || !hasMore}
          onClick={() => navigate("page", String(page + 1), true)}
          className="min-h-11 rounded-lg border border-zinc-300 bg-white px-4 py-2 font-medium text-zinc-800 disabled:opacity-50"
        >
          Siguiente
        </button>
      </nav>
    </section>
  );
}

function date(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Sin fecha";
  return new Intl.DateTimeFormat("es-MX", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}
