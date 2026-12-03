"use client";

import { useMemo, useState } from "react";

import { PIPELINE_TABLE_ANCHOR_ID, PipelineTable, type PipelineCloseFilter, type PipelineStageFilter } from "@/components/pipeline/pipeline-table";
import type { OpportunityStage, OpportunityWithStage } from "@/lib/db/opportunities";

// Paleta de estado fija (nunca tematizada) -- ver skill dataviz. good=ganado,
// critical=perdido. No se reutiliza el azul/esmeralda/rosa de Tailwind del
// tablero de abajo porque esos son solo tinte de tarjeta, no un indicador de
// estado real como esta barra.
const STATUS_GOOD = "#0ca30c";
const STATUS_CRITICAL = "#d03b3b";

// Clave sintetica para las oportunidades sin owner_user_id (visibles a todos
// bajo el mismo criterio "ve lo tuyo vs ve todo" del resto de la app) -- se
// tratan como un "vendedor" mas en el selector para que tambien se puedan
// mostrar u ocultar explicitamente.
const UNASSIGNED_KEY = "__unassigned__";

export type PipelineVendor = {
  label: string;
  userId: string;
};

type StageSummary = { totals: Map<string, number>; count: number };
type PipelineSummary = Record<OpportunityStage, StageSummary>;

function formatCurrency(value: number, currency: string): string {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency, currencyDisplay: "code" }).format(value);
}

// El roster de vendedores (getAppUsersByTenant) solo trae usuarios ACTUALES
// -- pero owner_user_id de una oportunidad vieja puede apuntar a un user_id
// que ya no existe en app_users (ej. un relink de Clerk, mismo tipo de
// deuda ya documentada en CLAUDE.md para created_by_user_id). Si "Todos"
// solo marcara los IDs del roster, esas oportunidades desaparecerian del
// Pipeline sin ningun checkbox que las represente -- silenciosamente, sin
// que nadie pueda volver a mostrarlas. Por eso el default y el boton
// "Todos" se calculan sobre TODOS los owner_user_id que de verdad aparecen
// en los datos, no solo sobre el roster conocido.
function buildEffectiveVendors(opportunities: OpportunityWithStage[], vendors: PipelineVendor[]): PipelineVendor[] {
  const knownIds = new Set(vendors.map((v) => v.userId));
  const orphanedIds = new Set<string>();

  for (const opp of opportunities) {
    if (opp.ownerUserId && !knownIds.has(opp.ownerUserId)) {
      orphanedIds.add(opp.ownerUserId);
    }
  }

  const orphanedVendors: PipelineVendor[] = [...orphanedIds].map((id) => ({
    label: `Vendedor sin cuenta activa (…${id.slice(-6)})`,
    userId: id,
  }));

  return [...vendors, ...orphanedVendors];
}

function computeSummary(opportunities: OpportunityWithStage[]): PipelineSummary {
  const summary: PipelineSummary = {
    paused: { totals: new Map(), count: 0 },
    no_decision: { totals: new Map(), count: 0 },
    lost: { totals: new Map(), count: 0 },
    open: { totals: new Map(), count: 0 },
    won: { totals: new Map(), count: 0 },
  };

  for (const opp of opportunities) {
    const stage = summary[opp.stage];
    stage.count += 1;
    const amounts = opp.proposalRelationship?.amounts
      ?? [{ currency: opp.commercialOptions?.amountCurrency === undefined ? "MXN" : opp.commercialOptions.amountCurrency, value: opp.amount }];
    for (const { currency, value } of amounts) {
      if (currency !== null && value !== 0) stage.totals.set(currency, (stage.totals.get(currency) ?? 0) + value);
    }
  }

  return summary;
}

// Cada tarjeta es un atajo a su seccion en la tabla de abajo: al hacer
// click fija el filtro "Estado" a ese stage y hace scroll hasta la tabla --
// evita duplicar el control de filtro, solo lo dispara desde otro lugar.
// Salvador, 2026-09-18.
function StatTile({
  accentClassName,
  totals,
  count,
  label,
  onSelect,
}: {
  accentClassName: string;
  totals: Map<string, number>;
  count: number;
  label: string;
  onSelect: () => void;
}) {
  return (
    <button
      className={`rounded-xl border p-4 text-left transition hover:brightness-95 ${accentClassName}`}
      onClick={onSelect}
      type="button"
    >
      <p className="text-xs font-medium text-zinc-600">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-zinc-900">{count}</p>
      <div className="mt-0.5 text-sm text-zinc-600">
        {totals.size ? [...totals].sort().map(([currency, value]) => <p key={currency}>{formatCurrency(value, currency)}</p>)
          : <p>{formatCurrency(0, "MXN")}</p>}
      </div>
    </button>
  );
}

// Tasa de cierre ponderada por monto (no por cantidad de tratos) -- decision
// confirmada con el usuario. Un pie de 2 rebanadas es un anti-patron
// documentado por el skill dataviz para "una proporcion contra un limite";
// se usa un Meter en su lugar, con la paleta de estado fija y ambos extremos
// etiquetados directamente (el color nunca es la unica señal).
function ClosingRateMeter({ currency, won, lost }: { currency: string; won: number; lost: number }) {
  const decidedTotal = won + lost;

  if (decidedTotal <= 0) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-4">
        <p className="text-sm font-semibold text-zinc-900">Tasa de cierre por monto</p>
        <p className="mt-2 text-sm text-zinc-500">Aún no hay monto ganado ni perdido para calcular una tasa de cierre.</p>
      </div>
    );
  }

  const wonPct = (won / decidedTotal) * 100;

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-zinc-900">Tasa de cierre por monto · {currency}</p>
        <p className="text-sm font-semibold text-zinc-900">{wonPct.toFixed(0)}% ganado</p>
      </div>
      <div
        aria-label={`${wonPct.toFixed(0)}% del monto decidido fue ganado`}
        className="mt-3 flex h-3 w-full overflow-hidden rounded-full bg-zinc-100"
        role="img"
      >
        <div style={{ backgroundColor: STATUS_GOOD, width: `${wonPct}%` }} />
        <div className="w-0.5 shrink-0 bg-white" />
        <div style={{ backgroundColor: STATUS_CRITICAL, width: `${100 - wonPct}%` }} />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-zinc-600">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: STATUS_GOOD }} />
          Ganado: {formatCurrency(won, currency)}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: STATUS_CRITICAL }} />
          Perdido: {formatCurrency(lost, currency)}
        </span>
      </div>
    </div>
  );
}

// Selector "ver por vendedor" -- solo para quien ya puede ver todo el
// tenant (owner/admin/superadmin). No es un mecanismo de seguridad nuevo:
// el servidor ya solo envia al navegador lo que ese rol tiene autorizado
// ver (getOpportunityPipelineByTenant con canSeeAll=true trae TODO el
// tenant cuando corresponde) -- este control solo filtra en el cliente
// sobre datos que ya llegaron legitimamente, para poder verse a si mismo
// como vendedor, a otro vendedor, a varios juntos, o por separado.
// Salvador, 2026-09-17.
function VendorFilter({
  onChange,
  selectedIds,
  vendors,
  viewerUserId,
}: {
  onChange: (next: Set<string>) => void;
  selectedIds: Set<string>;
  vendors: PipelineVendor[];
  viewerUserId: string | null;
}) {
  const [search, setSearch] = useState("");

  const allIds = useMemo(() => [UNASSIGNED_KEY, ...vendors.map((v) => v.userId)], [vendors]);

  const visibleVendors = useMemo(() => {
    const options: PipelineVendor[] = [{ label: "Sin asignar", userId: UNASSIGNED_KEY }, ...vendors];
    const q = search.trim().toLowerCase();
    if (q.length === 0) return options;
    return options.filter((v) => v.label.toLowerCase().includes(q));
  }, [vendors, search]);

  function toggle(userId: string) {
    const next = new Set(selectedIds);
    if (next.has(userId)) {
      next.delete(userId);
    } else {
      next.add(userId);
    }
    onChange(next);
  }

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900">Ver por vendedor</h2>
          <p className="text-xs text-zinc-500">
            Marca o desmarca para verte a ti mismo, a otro vendedor, a varios juntos, o por separado.
          </p>
        </div>
        <div className="flex gap-2 text-xs font-medium text-zinc-600">
          <button className="rounded-full border border-zinc-300 px-2.5 py-1 hover:bg-zinc-50" onClick={() => onChange(new Set(allIds))} type="button">
            Todos
          </button>
          {viewerUserId ? (
            <button
              className="rounded-full border border-zinc-300 px-2.5 py-1 hover:bg-zinc-50"
              onClick={() => onChange(new Set([viewerUserId]))}
              type="button"
            >
              Solo yo
            </button>
          ) : null}
          <button className="rounded-full border border-zinc-300 px-2.5 py-1 hover:bg-zinc-50" onClick={() => onChange(new Set())} type="button">
            Ninguno
          </button>
        </div>
      </div>

      <input
        className="mt-3 w-full max-w-xs rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-1.5 text-sm text-zinc-800 placeholder:text-zinc-400"
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Buscar vendedor..."
        type="search"
        value={search}
      />

      <div className="mt-3 flex flex-wrap gap-2">
        {visibleVendors.map((vendor) => (
          <label
            className="flex items-center gap-2 rounded-full border border-zinc-300 bg-zinc-50 px-3 py-1.5 text-sm text-zinc-700"
            key={vendor.userId}
          >
            <input checked={selectedIds.has(vendor.userId)} onChange={() => toggle(vendor.userId)} type="checkbox" />
            {vendor.label}
            {vendor.userId === viewerUserId ? " (tú)" : ""}
          </label>
        ))}
        {visibleVendors.length === 0 ? <p className="text-sm text-zinc-500">Ningún vendedor coincide con la búsqueda.</p> : null}
      </div>
    </section>
  );
}

export function PipelineDashboard({
  canSeeAll,
  opportunities,
  vendors,
  viewerUserId,
}: {
  canSeeAll: boolean;
  opportunities: OpportunityWithStage[];
  vendors: PipelineVendor[];
  viewerUserId: string | null;
}) {
  const effectiveVendors = useMemo(() => buildEffectiveVendors(opportunities, vendors), [opportunities, vendors]);
  const showVendorFilter = canSeeAll && effectiveVendors.length > 0;

  const [selectedVendorIds, setSelectedVendorIds] = useState<Set<string>>(
    () => new Set([UNASSIGNED_KEY, ...effectiveVendors.map((v) => v.userId)]),
  );
  const [stageFilter, setStageFilter] = useState<PipelineStageFilter>("all");
  const [closeFilter, setCloseFilter] = useState<PipelineCloseFilter>("all");
  const [clientFilter, setClientFilter] = useState<string | null>("");
  const [search, setSearch] = useState("");

  const clients = useMemo(() => {
    const byId = new Map<string, string>();
    for (const opportunity of opportunities) {
      if (opportunity.clientId) {
        byId.set(opportunity.clientId, opportunity.clientCompany?.trim() || "Cliente sin nombre");
      }
    }
    return [...byId].map(([clientId, label]) => ({ clientId, label }))
      .sort((a, b) => a.label.localeCompare(b.label, "es-MX", { sensitivity: "base" }));
  }, [opportunities]);

  const filteredOpportunities = useMemo(() => {
    return opportunities.filter((opp) =>
      (!showVendorFilter || selectedVendorIds.has(opp.ownerUserId ?? UNASSIGNED_KEY)) &&
      (clientFilter === "" || opp.clientId === clientFilter),
    );
  }, [opportunities, selectedVendorIds, showVendorFilter, clientFilter]);

  const summary = useMemo(() => computeSummary(filteredOpportunities), [filteredOpportunities]);
  const closingCurrencies = [...new Set([...summary.won.totals.keys(), ...summary.lost.totals.keys()])].sort();
  const openAges = filteredOpportunities.filter((opp) => opp.stage === "open" && opp.lifetimeDays !== null);
  const wonCycles = filteredOpportunities.filter((opp) => opp.stage === "won" && opp.lifetimeDays !== null);
  const undatedWins = filteredOpportunities.filter((opp) => opp.stage === "won" && opp.closedAt === null);
  const winsToReview = filteredOpportunities.filter((opp) => opp.stage === "won" && opp.closedAt !== null && opp.lifetimeDays === null);
  const averageDays = (items: OpportunityWithStage[]) => items.length
    ? `${(items.reduce((sum, opp) => sum + (opp.lifetimeDays ?? 0), 0) / items.length).toFixed(1)} días`
    : "Sin datos";

  function goToStage(stage: PipelineStageFilter, close: PipelineCloseFilter = "all") {
    setStageFilter(stage);
    setCloseFilter(close);
    setSearch("");
    document.getElementById(PIPELINE_TABLE_ANCHOR_ID)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="space-y-6">
      {showVendorFilter ? (
        <VendorFilter onChange={setSelectedVendorIds} selectedIds={selectedVendorIds} vendors={effectiveVendors} viewerUserId={viewerUserId} />
      ) : null}

      {filteredOpportunities.some(o=>o.commercialOptions?.reviewRequired) ? <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">Hay alternativas de una misma oportunidad marcadas ganadas a la vez. Sus importes requieren conciliación y se excluyen del total de esta vista.</p> : null}
      {filteredOpportunities.some(o=>o.stage === "open" && o.commercialOptions && !o.commercialOptions.selectedOptionId) ? <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Las oportunidades con alternativas sin elegir muestran un rango en la tabla. Sus importes no se suman al total abierto hasta elegir una opción.</p> : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile
          accentClassName="border-blue-200 bg-blue-50"
          totals={summary.open.totals}
          count={summary.open.count}
          label="Abiertas"
          onSelect={() => goToStage("open")}
        />
        <StatTile
          accentClassName="border-emerald-200 bg-emerald-50"
          totals={summary.won.totals}
          count={summary.won.count}
          label="Ganadas"
          onSelect={() => goToStage("won")}
        />
        <StatTile
          accentClassName="border-rose-200 bg-rose-50"
          totals={summary.lost.totals}
          count={summary.lost.count}
          label="Perdidas"
          onSelect={() => goToStage("lost")}
        />
      </div>

      {closingCurrencies.length ? closingCurrencies.map(currency => <ClosingRateMeter key={currency} currency={currency}
        won={summary.won.totals.get(currency) ?? 0} lost={summary.lost.totals.get(currency) ?? 0} />)
        : <ClosingRateMeter currency="MXN" won={0} lost={0} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-zinc-200 bg-white p-4">
          <p className="text-sm font-semibold text-zinc-900">Antigüedad promedio de abiertas</p>
          <p className="mt-1 text-2xl font-semibold text-zinc-900">{averageDays(openAges)}</p>
          <p className="text-xs text-zinc-500">{openAges.length} oportunidades abiertas del filtro actual.</p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4">
          <p className="text-sm font-semibold text-zinc-900">Tiempo promedio para ganar</p>
          <p className="mt-1 text-2xl font-semibold text-zinc-900">
            {wonCycles.length > 0 ? averageDays(wonCycles) : summary.won.count > 0 ? "Aún sin cierres calculables" : "Aún sin ganadas"}
          </p>
          <p className="text-xs text-zinc-500">Calculado con {wonCycles.length} de {summary.won.count} ganadas de los filtros de vendedor y cliente.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {([
              { filter: "calculable", label: "Incluidas en el promedio", count: wonCycles.length },
              { filter: "undated", label: "Sin fecha de cierre", count: undatedWins.length },
              { filter: "review", label: "Fechas por revisar", count: winsToReview.length },
            ] as const).map(({ filter, label, count }) => (
              <button
                aria-controls={PIPELINE_TABLE_ANCHOR_ID}
                aria-pressed={stageFilter === "won" && closeFilter === filter}
                className="rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50 aria-pressed:border-zinc-600 aria-pressed:bg-zinc-100"
                key={filter}
                onClick={() => goToStage("won", filter)}
                type="button"
              >
                {label}: {count}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 text-sm text-zinc-800">
        <button type="button" className="rounded-lg border border-zinc-300 bg-white p-3" onClick={() => goToStage("paused")}>Pausadas: {summary.paused.count}</button>
        <button type="button" className="rounded-lg border border-zinc-300 bg-white p-3" onClick={() => goToStage("no_decision")}>Cerradas sin decisión: {summary.no_decision.count}</button>
        <span className="self-center text-xs">Fuera del total abierto y de la tasa de cierre ganado/perdido.</span>
      </div>
      {opportunities.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-12 text-center">
          <p className="text-sm text-zinc-500">
            Aún no hay oportunidades registradas.
          </p>
        </div>
      ) : (
        <PipelineTable
          canChooseOptions={canSeeAll}
          viewerUserId={viewerUserId}
          clients={clients}
          clientFilter={clientFilter}
          onClientFilterChange={setClientFilter}
          closeFilter={closeFilter}
          onCloseFilterChange={setCloseFilter}
          onSearchChange={setSearch}
          onStageFilterChange={(stage) => {
            setStageFilter(stage);
            setCloseFilter("all");
          }}
          opportunities={filteredOpportunities}
          search={search}
          stageFilter={stageFilter}
        />
      )}
    </div>
  );
}
