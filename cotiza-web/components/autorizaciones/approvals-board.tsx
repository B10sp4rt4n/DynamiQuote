"use client";

import Link from "next/link";
import { useState } from "react";
import type { ApprovalNotice } from "@/lib/db/won-consolidation";
import { APPROVAL_CASE_STATES, approvalMatchesPerspective, approvalTimestamp, isApprovalHistory, isApprovalPending, isApprovalRejected, isApprovalAuthorized, type ApprovalCaseSummary, type ApprovalPerspective, type ApprovalAudience } from "@/lib/domain/approval-worklist";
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
  const rejection = item.decisions?.find(decision => decision.current && decision.decision === "rejected");
  return <article className={`min-w-0 overflow-hidden rounded-xl border bg-white ${history ? "border-zinc-300" : "border-amber-300"}`} aria-label={`${item.customer || "Cliente por confirmar"} · ${item.projectName} · ${item.proposalNumber || "Sin folio"}`}>
    <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-sm font-semibold ${ready ? "border-blue-300 bg-blue-50 text-blue-950" : status.tone}`}>
      <span>{ready ? "Lista para consolidar" : status.label}</span>
      {notice ? <span className="rounded-md bg-white px-2 py-1 text-blue-900 ring-1 ring-blue-300">Requiere tu aprobación</span> : null}
    </div>
    <div className="space-y-4 p-4">
      <div className="break-words">
        <p className="mb-2 text-xs font-semibold text-zinc-700">{item.phase === "internal" ? "Aprobación interna de propuesta" : "Validación del cierre aceptado"}</p>
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-600">Cliente</p>
        <h3 className="mt-1 text-lg font-bold leading-snug text-zinc-950">{item.customer || "Cliente por confirmar"}</h3>
        <p className="mt-2 text-base font-semibold text-zinc-800">{item.projectName}</p>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-zinc-700">
          <Link href={`/propuestas/${encodeURIComponent(item.proposalId)}`} title="Abrir propuesta completa" aria-label={`Abrir propuesta completa ${item.proposalNumber || item.projectName}`} className="inline-flex min-h-11 items-center rounded-md border border-blue-200 bg-blue-50 px-2 py-1 font-semibold text-blue-900 underline underline-offset-2 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
            {item.proposalNumber || "Folio por confirmar"}
          </Link>
          {item.opportunityNumber ? <span className="py-1">{item.opportunityNumber}</span> : null}
        </p>
      </div>
      <dl className="grid gap-3 border-y border-zinc-200 py-3 text-sm sm:grid-cols-2">
        <div><dt className="text-zinc-600">Importe antes de IVA</dt><dd className="mt-1 font-semibold text-zinc-950">{item.amount !== null && item.currency ? `${item.amount.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${item.currency}` : "Por confirmar"}</dd></div>
        <div><dt className="text-zinc-600">{item.phase === "internal" ? "Solicitud enviada" : "Aceptación registrada"}</dt><dd className="mt-1 font-semibold text-zinc-950">{item.phase === "internal" ? approvalTimestamp(item.requestedAt) : calendarDate(item.acceptedOn)}</dd></div>
      </dl>
      {isApprovalRejected(item) ? <div className="space-y-1 break-words rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-950">
        <p className="font-bold">Rechazo registrado</p>
        {rejection ? <><p>Rechazó: <strong>{rejection.actorName}</strong> · {approvalTimestamp(rejection.recordedAt)}</p><p className="whitespace-pre-wrap">Motivo: {rejection.reason}</p></> : <p>El estado indica rechazo, pero no hay una decisión nominal con motivo registrada para esta revisión.</p>}
      </div> : null}
      {!history ? <div className="space-y-2 text-sm">
        <p className="font-semibold text-zinc-900">{item.completed} de {item.required} autorizaciones completas</p>
        <p className="text-zinc-700">{ready ? "Las autorizaciones están completas. Falta consolidar el cierre." : status.next}</p>
        {item.pendingRequirements.length ? <ul className="space-y-2">{item.pendingRequirements.map((requirement, index) => <li key={`${requirement.label}:${index}`} className="break-words rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-zinc-900">
          <p className="font-medium">{requirement.observed ? "Observado: " : "Pendiente: "}{requirement.label}</p>
          <p className="mt-1">Responsable: <strong>{requirement.responsible || "Por asignar"}</strong></p>
        </li>)}</ul> : null}
      </div> : <p className="text-sm text-zinc-700">{status.next}</p>}
      <p className="break-words text-sm text-zinc-600">{item.phase === "internal" ? `Solicitó: ${item.requesterName || "Solicitante registrado"}.` : `Registró la aceptación: ${item.acceptedByName}.`}</p>
      {item.decisions?.length ? <details className="rounded-lg border border-zinc-300 p-3 text-sm"><summary className="min-h-8 cursor-pointer font-semibold">Decisiones e historial ({item.decisions.length})</summary>
        <ul className="mt-2 space-y-3">{item.decisions.map(decision => <li key={decision.id} className="break-words border-t border-zinc-200 pt-2">
          <p className="font-semibold">{{ approved: "Autorizada", rejected: "Rechazada", waived: "Excepción autorizada", overridden: "Autorización excepcional" }[decision.decision]} · {decision.label}</p>
          <p>{decision.actorName} · {approvalTimestamp(decision.recordedAt)} · {decision.current ? "Revisión actual" : "Historial"}</p><p className="whitespace-pre-wrap">{decision.reason}</p>
        </li>)}</ul></details> : null}
      <Link href={item.phase === "internal" ? `/propuestas?proposalId=${encodeURIComponent(item.proposalId)}` : `/autorizaciones/${encodeURIComponent(item.proposalId)}`} className={`inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4 py-2 text-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${history ? "border border-zinc-400 bg-white text-zinc-900 hover:bg-zinc-100" : "bg-blue-800 text-white hover:bg-blue-900"}`}>
        {item.phase === "internal" ? "Revisar propuesta" : history ? "Ver historial" : notice ? "Revisar mi validación" : "Ver validaciones"}<span className="sr-only"> de {item.proposalNumber || item.projectName}</span>
      </Link>
    </div>
  </article>;
}

export function ApprovalsBoard({ cases, notices, tenantId, tenantName, canSeeCompany = false }: { cases: ApprovalCaseSummary[]; notices: ApprovalNotice[]; tenantId: string; tenantName: string; canSeeCompany?: boolean }) {
  const [search, setSearch] = useState("");
  const [perspective, setPerspective] = useState<ApprovalPerspective>(() => cases.some(item => item.sentByMe) ? "sent" : "received");
  const [audience, setAudience] = useState<ApprovalAudience>(() => canSeeCompany && !cases.some(item => item.sentByMe || item.receivedByMe) ? "company" : "personal");
  const query = searchable(search.trim());
  const viewCases = cases.filter(item => approvalMatchesPerspective(item, perspective, audience));
  const matches = (item: ApprovalCaseSummary) => !query || searchable([item.customer, item.projectName, item.proposalNumber, item.opportunityNumber].filter(Boolean).join(" ")).includes(query);
  const visible = viewCases.filter(matches);
  const pending = visible.filter(isApprovalPending), rejected = visible.filter(isApprovalRejected), history = visible.filter(isApprovalHistory);
  const ready = visible.filter(item => isApprovalAuthorized(item) && !isApprovalHistory(item));
  const ownNotices = new Map(notices.map(item => [item.proposalId, item]));
  const heading = audience === "company" ? perspective === "sent" ? "Solicitudes emitidas por la empresa" : "Autorizaciones de la empresa" : perspective === "sent" ? "Seguimiento de mis solicitudes" : "Solicitudes recibidas para autorizar";
  const grid = (items: ApprovalCaseSummary[]) => <div className="grid items-start gap-4 xl:grid-cols-2">{items.map(item => <ApprovalCard key={item.proposalId} item={item} notice={perspective === "received" ? ownNotices.get(item.proposalId) : undefined} />)}</div>;
  return <div className="space-y-6 text-zinc-900 [color-scheme:light]">
    <div role="tablist" aria-label="Perspectiva de autorizaciones" className="flex flex-wrap gap-2">
      {([['sent','Mis solicitudes'],['received','Por autorizar']] as const).map(([value,label]) => <button key={value} type="button" role="tab" id={`approval-tab-${value}`} aria-controls="approval-perspective-panel" aria-selected={perspective === value} onClick={() => setPerspective(value)} className={`min-h-11 rounded-lg border px-4 py-2 text-sm font-bold focus-visible:outline-2 focus-visible:outline-blue-700 ${perspective === value ? "border-blue-800 bg-blue-800 text-white" : "border-zinc-400 bg-white text-zinc-900"}`}>{label}</button>)}
    </div>
    <div role="tabpanel" id="approval-perspective-panel" aria-labelledby={`approval-tab-${perspective}`} className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h2 className="text-xl font-bold">{heading}</h2><p className="mt-1 text-sm text-zinc-700">{perspective === "sent" ? "Consulta quién debe resolver y el resultado de cada solicitud." : "Consulta las solicitudes asignadas y las decisiones emitidas."}</p></div>
        {canSeeCompany ? <label className="text-sm font-semibold">Alcance<select aria-label="Alcance de autorizaciones" value={audience} onChange={event => setAudience(event.target.value as ApprovalAudience)} className="mt-1 block min-h-11 rounded-lg border border-zinc-400 bg-white px-3 py-2 text-zinc-950"><option value="personal">Mi actividad</option><option value="company">Empresa</option></select></label> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4"><p className="text-3xl font-bold text-amber-950">{pending.length}</p><p className="mt-1 font-semibold text-amber-950">En autorización</p></div>
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-4"><p className="text-3xl font-bold text-rose-950">{rejected.length}</p><p className="mt-1 font-semibold text-rose-950">Rechazadas</p></div>
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4"><p className="text-3xl font-bold text-emerald-950">{visible.filter(isApprovalAuthorized).length}</p><p className="mt-1 font-semibold text-emerald-950">Autorizadas</p></div>
      </div>
      <label className="block text-sm font-semibold text-zinc-800">Buscar por cliente, proyecto o folio
        <input type="search" maxLength={200} value={search} onChange={event => setSearch(event.target.value)} placeholder="Ej. Price Shoes, hidrolavadora o PROP-2026-0303" className="mt-2 min-h-11 w-full rounded-lg border border-zinc-400 bg-white px-3 py-2 font-normal text-zinc-950 placeholder:text-zinc-500 focus-visible:outline-2 focus-visible:outline-blue-700" />
      </label>
      <ApprovalReportActions key={`${perspective}:${audience}`} tenantId={tenantId} tenantName={tenantName} cases={viewCases} search={search} perspective={perspective} audience={audience} />
      <p className="sr-only" role="status">{visible.length} expedientes coinciden con la búsqueda.</p>
      {rejected.length ? <section aria-labelledby="rejected-heading" className="space-y-3"><h2 id="rejected-heading" className="text-xl font-bold text-rose-950">Rechazadas ({rejected.length})</h2>{grid(rejected)}</section> : null}
      <section aria-labelledby="accepted-projects-heading" className="space-y-3"><h2 id="accepted-projects-heading" className="text-xl font-bold">En autorización ({pending.length})</h2>
        {pending.length ? grid(pending) : <p className="rounded-lg border border-zinc-300 bg-zinc-50 p-4 text-sm text-zinc-700">{query ? "No hay solicitudes en autorización que coincidan con la búsqueda." : "No hay solicitudes en autorización en esta vista."}</p>}
      </section>
      {ready.length ? <section className="space-y-3" aria-label="Autorizadas pendientes de cierre"><h2 className="text-xl font-bold">Autorizadas, pendientes de cierre ({ready.length})</h2>{grid(ready)}</section> : null}
      {history.length ? <details key={query ? "search" : "idle"} open={query ? true : undefined} className="rounded-xl border border-zinc-300 bg-zinc-50 p-4"><summary className="min-h-11 cursor-pointer py-2 font-semibold text-zinc-800">Historial: autorizadas y retiradas ({history.length})</summary><div className="mt-3">{grid(history)}</div></details> : null}
      {!visible.length ? <p className="text-sm text-zinc-700">No hay expedientes para esta perspectiva y búsqueda.</p> : null}
    </div>
  </div>;
}
