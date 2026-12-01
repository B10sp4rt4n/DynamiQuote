"use client";

import Link from "next/link";
import { useState } from "react";
import type { ApprovalNotice } from "@/lib/db/won-consolidation";
import { APPROVAL_CASE_STATES, isApprovalHistory, type ApprovalCaseSummary } from "@/lib/domain/approval-worklist";
import { ApprovalReportActions } from "./approval-report-actions";

function calendarDate(value: string) {
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? "Fecha por confirmar" : parsed.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function searchable(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-MX");
}

function ApprovalCard({ item, notice }: { item: ApprovalCaseSummary; notice?: ApprovalNotice }) {
  const status = APPROVAL_CASE_STATES[item.state];
  const history = isApprovalHistory(item);
  const ready = item.state === "pending" && item.completed === item.required;
  return <article className={`min-w-0 overflow-hidden rounded-xl border bg-white ${history ? "border-zinc-300" : "border-amber-300"}`} aria-label={`${item.customer || "Cliente por confirmar"} · ${item.projectName} · ${item.proposalNumber || "Sin folio"}`}>
    <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-sm font-semibold ${ready ? "border-blue-300 bg-blue-50 text-blue-950" : status.tone}`}>
      <span>{ready ? "Lista para consolidar" : status.label}</span>
      {notice ? <span className="rounded-md bg-white px-2 py-1 text-blue-900 ring-1 ring-blue-300">Requiere tu aprobación</span> : null}
    </div>
    <div className="space-y-4 p-4">
      <div className="break-words">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-600">Cliente</p>
        <h3 className="mt-1 text-lg font-bold leading-snug text-zinc-950">{item.customer || "Cliente por confirmar"}</h3>
        <p className="mt-2 text-base font-semibold text-zinc-800">{item.projectName}</p>
        <p className="mt-2 flex flex-wrap gap-2 text-sm text-zinc-700"><span className="rounded-md bg-zinc-100 px-2 py-1 font-semibold">{item.proposalNumber || "Folio por confirmar"}</span>{item.opportunityNumber ? <span className="py-1">{item.opportunityNumber}</span> : null}</p>
      </div>
      <dl className="grid gap-3 border-y border-zinc-200 py-3 text-sm sm:grid-cols-2">
        <div><dt className="text-zinc-600">Importe antes de IVA</dt><dd className="mt-1 font-semibold text-zinc-950">{item.amount !== null && item.currency ? `${item.amount.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${item.currency}` : "Por confirmar"}</dd></div>
        <div><dt className="text-zinc-600">Aceptación registrada</dt><dd className="mt-1 font-semibold text-zinc-950">{calendarDate(item.acceptedOn)}</dd></div>
      </dl>
      {!history ? <div className="space-y-2 text-sm">
        <p className="font-semibold text-zinc-900">{item.completed} de {item.required} autorizaciones completas</p>
        <p className="text-zinc-700">{ready ? "Las autorizaciones están completas. Falta consolidar el cierre." : status.next}</p>
        {item.pendingRequirements.length ? <ul className="space-y-2">{item.pendingRequirements.map((requirement, index) => <li key={`${requirement.label}:${index}`} className="break-words rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-zinc-900">
          <p className="font-medium">{requirement.observed ? "Observado: " : "Pendiente: "}{requirement.label}</p>
          <p className="mt-1">Responsable: <strong>{requirement.responsible || "Por asignar"}</strong></p>
        </li>)}</ul> : null}
      </div> : <p className="text-sm text-zinc-700">{status.next}</p>}
      <p className="break-words text-sm text-zinc-600">Registró la aceptación: {item.acceptedByName}.</p>
      <Link href={`/autorizaciones/${encodeURIComponent(item.proposalId)}`} className={`inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4 py-2 text-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${history ? "border border-zinc-400 bg-white text-zinc-900 hover:bg-zinc-100" : "bg-blue-800 text-white hover:bg-blue-900"}`}>
        {history ? "Ver historial" : notice ? "Revisar mi validación" : "Ver validaciones"}<span className="sr-only"> de {item.proposalNumber || item.projectName}</span>
      </Link>
    </div>
  </article>;
}

export function ApprovalsBoard({ cases, notices, tenantId, tenantName }: { cases: ApprovalCaseSummary[]; notices: ApprovalNotice[]; tenantId: string; tenantName: string }) {
  const [search, setSearch] = useState("");
  const query = searchable(search.trim());
  const matches = (values: Array<string | null | undefined>) => !query || searchable(values.filter(Boolean).join(" ")).includes(query);
  const pending = cases.filter(item => !isApprovalHistory(item));
  const history = cases.filter(isApprovalHistory);
  const visible = pending.filter(item => matches([item.customer, item.projectName, item.proposalNumber, item.opportunityNumber]));
  const visibleHistory = history.filter(item => matches([item.customer, item.projectName, item.proposalNumber, item.opportunityNumber]));
  const internal = notices.filter(item => item.kind === "internal");
  const visibleInternal = internal.filter(item => matches([item.recipientCompany, item.projectName, item.proposalNumber]));
  const ownNotices = new Map(notices.filter(item => item.kind === "consolidation").map(item => [item.proposalId, item]));
  return <div className="space-y-6 text-zinc-900 [color-scheme:light]">
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4"><p className="text-3xl font-bold text-amber-950">{pending.length}</p><p className="mt-1 font-semibold text-amber-950">Aceptaciones por validar</p></div>
      <div className="rounded-xl border border-blue-300 bg-blue-50 p-4"><p className="text-3xl font-bold text-blue-950">{notices.length}</p><p className="mt-1 font-semibold text-blue-950">Requieren tu aprobación</p></div>
      <div className="rounded-xl border border-zinc-300 bg-zinc-100 p-4"><p className="text-3xl font-bold text-zinc-900">{history.length}</p><p className="mt-1 font-semibold text-zinc-800">Casos en historial</p></div>
    </div>
    <label className="block text-sm font-semibold text-zinc-800">Buscar por cliente, proyecto o folio
      <input type="search" maxLength={200} value={search} onChange={event => setSearch(event.target.value)} placeholder="Ej. Price Shoes, hidrolavadora o PROP-2026-0303" className="mt-2 min-h-11 w-full rounded-lg border border-zinc-400 bg-white px-3 py-2 font-normal text-zinc-950 placeholder:text-zinc-500 focus-visible:outline-2 focus-visible:outline-blue-700" />
    </label>
    <ApprovalReportActions tenantId={tenantId} tenantName={tenantName} cases={cases} search={search} />
    <section aria-labelledby="accepted-projects-heading" className="space-y-4">
      <div><h2 id="accepted-projects-heading" className="text-xl font-bold text-zinc-950">Aceptaciones por validar ({visible.length})</h2><p className="mt-1 text-sm text-zinc-700">Cada ficha identifica un proyecto y muestra qué falta para consolidarlo como ganado.</p></div>
      <p className="sr-only" role="status">{visible.length} aceptaciones y {visibleInternal.length} revisiones internas coinciden con la búsqueda.</p>
      {visible.length ? <div className="grid items-start gap-4 xl:grid-cols-2">{visible.map(item => <ApprovalCard key={item.proposalId} item={item} notice={ownNotices.get(item.proposalId)} />)}</div> : <p className="rounded-lg border border-zinc-300 bg-zinc-50 p-4 text-sm text-zinc-700">{query ? "No hay aceptaciones que coincidan con la búsqueda." : "No hay aceptaciones pendientes de validación visibles para ti."}</p>}
    </section>
    {internal.length ? <section aria-labelledby="internal-reviews-heading" className="space-y-3 rounded-xl border border-blue-300 bg-blue-50 p-4">
      <h2 id="internal-reviews-heading" className="text-lg font-bold text-blue-950">Revisión interna de propuestas ({visibleInternal.length})</h2>
      <p className="text-sm text-blue-950">Requieren tu autorización interna. Esta etapa no acredita la aceptación del cliente.</p>
      <ul className="space-y-3">{visibleInternal.map(item => <li key={item.key}><Link href={item.href} className="block min-h-11 break-words rounded-lg border border-blue-300 bg-white p-4 text-blue-950 hover:border-blue-700 focus-visible:outline-2 focus-visible:outline-blue-700"><strong className="block">{item.recipientCompany}</strong><span className="mt-1 block font-semibold">{item.projectName || "Proyecto sin nombre"}</span><span className="mt-1 block text-sm">{item.proposalNumber} · {item.requirements.join(" · ")}</span><span className="mt-2 block text-sm font-semibold underline">Revisar propuesta →</span></Link></li>)}</ul>
      {!visibleInternal.length ? <p className="text-sm text-blue-950">No hay revisiones internas que coincidan con la búsqueda.</p> : null}
    </section> : null}
    {history.length ? <details key={query ? "search" : "idle"} open={query ? true : undefined} className="rounded-xl border border-zinc-300 bg-zinc-50 p-4">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold text-zinc-800">Historial: ganadas y aceptaciones retiradas ({visibleHistory.length})</summary>
      <div className="mt-3 grid items-start gap-4 xl:grid-cols-2">{visibleHistory.map(item => <ApprovalCard key={item.proposalId} item={item} />)}</div>
      {!visibleHistory.length ? <p className="text-sm text-zinc-700">No hay casos en historial que coincidan con la búsqueda.</p> : null}
    </details> : null}
  </div>;
}
