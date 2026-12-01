"use client";
import { useState } from "react";
import { APPROVAL_REPORT_SCOPES, filterApprovalReport, type ApprovalReportScope } from "@/lib/domain/approval-report";
import type { ApprovalCaseSummary, ApprovalPerspective, ApprovalAudience } from "@/lib/domain/approval-worklist";

export function ApprovalReportActions({ tenantId, tenantName, cases, search, perspective = "sent", audience = "personal" }: { tenantId: string; tenantName: string; cases: ApprovalCaseSummary[]; search: string; perspective?: ApprovalPerspective; audience?: ApprovalAudience }) {
  const [scope, setScope] = useState<ApprovalReportScope>("pending");
  const params = new URLSearchParams({ tenant: tenantId, scope, perspective, audience });
  if (search.trim()) params.set("q", search.trim());
  const href = `/api/authorizations/report?${params}`;
  const count = filterApprovalReport(cases, scope, search).length;
  return <section aria-label="Reporte para imprimir" className="space-y-3 rounded-xl border border-zinc-300 bg-zinc-50 p-4 text-zinc-900">
    <div><h2 className="text-lg font-bold">Reporte para imprimir</h2><p className="mt-1 break-words text-sm text-zinc-700">{tenantName} · {perspective === "sent" ? "Solicitudes emitidas" : "Solicitudes recibidas"} · {audience === "company" ? "Vista de la empresa" : "Mi actividad"}.</p></div>
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      <label className="block text-sm font-semibold">Contenido del reporte
        <select aria-label="Contenido del reporte" value={scope} onChange={event => setScope(event.target.value as ApprovalReportScope)} className="mt-1 block min-h-11 w-full rounded-lg border border-zinc-400 bg-white px-3 py-2 text-zinc-950 sm:w-auto">
          {Object.entries(APPROVAL_REPORT_SCOPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-blue-800 px-4 py-2 text-center text-sm font-semibold text-white hover:bg-blue-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">Abrir para imprimir</a>
      <a href={`${href}&download=1`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-zinc-400 bg-white px-4 py-2 text-center text-sm font-semibold text-zinc-900 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-700">Descargar PDF</a>
    </div>
    <p role="status" className="text-sm text-zinc-700">{count} expedientes según la búsqueda actual. El PDF se abre en otra pestaña, listo para imprimir o guardar.</p>
  </section>;
}
