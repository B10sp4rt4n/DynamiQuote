"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { portalAreas, type PortalArea, type PortalData, type PortalOperation } from "@/lib/suite/portal-types";
import { commercialClosure, portalOperations, portalViews, type PortalView } from "@/lib/suite/portal-visibility";

const icons = ["◉", "↗", "▤", "◈", "⚙"];
const panel = "rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6";
const button = "inline-flex min-h-11 items-center justify-center rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2";
const captions: Record<PortalArea, string> = {
  Inicio: "Una operación. Todo su recorrido.",
  Comercial: "De la oportunidad a la propuesta.",
  Fiscal: "El documento y su estado, con evidencia.",
  Inteligencia: "La lectura de CIMA para esta operación.",
  Administración: "El acceso y la empresa bajo control.",
};
function date(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Sin fecha registrada";
  return new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City" }).format(new Date(value));
}
function amount(value: string | null, currency: string | null) {
  if (value === null) return "Sin documento";
  return `${new Intl.NumberFormat("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} ${currency ?? ""}`;
}
function Badge({ operation }: { operation: PortalOperation }) {
  return <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${operation.cancelled ? "bg-rose-50 text-rose-800" : operation.hasXml ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>{operation.fiscalStatus}</span>;
}
function OperationBadges({ operation }: { operation: PortalOperation }) {
  const closure = commercialClosure(operation);
  return <div className="flex flex-wrap gap-2"><Badge operation={operation} />{closure ? <span className="inline-flex rounded-full bg-zinc-200 px-3 py-1 text-xs font-semibold text-zinc-800">{closure}</span> : null}</div>;
}
function Field({ label, value }: { label: string; value: string | null }) {
  return <div className="min-w-0"><dt className="text-xs text-zinc-500">{label}</dt><dd className="mt-1 break-words text-sm font-medium text-zinc-900">{value || "Sin referencia"}</dd></div>;
}

export function PortalShell({ data, area, selectedId, listView = "activas", accountControl }: {
  data: PortalData; area: PortalArea; selectedId: string | null; listView?: PortalView; accountControl?: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const operations = portalOperations(data.operations, listView);
  const selected = operations.find(o => o.id === selectedId);
  const historicalSelection = !selected ? data.operations.find(o => o.id === selectedId) : undefined;
  const otherView = historicalSelection && portalOperations(data.operations, "historial").some(o => o.id === historicalSelection.id) ? "historial" : "activas";
  function href(nextArea: PortalArea, id = selectedId, view = listView) {
    const query = new URLSearchParams({ area: nextArea, vista: view });
    if (id) query.set("operacion", id);
    return `/portal?${query}`;
  }
  const issues = operations.filter(o => o.issues.length).length;
  return <div className="min-h-screen bg-zinc-100 text-zinc-900 lg:grid lg:grid-cols-[238px_minmax(0,1fr)]">
    <aside className="flex min-w-0 flex-col bg-zinc-950 p-5 text-white lg:sticky lg:top-0 lg:h-screen lg:p-7">
      <Link href={href("Inicio")} className="flex items-center gap-3 rounded focus-visible:outline-2 focus-visible:outline-orange-400">
        <span className="grid h-11 w-11 place-items-center rounded-xl border-b-4 border-orange-500 bg-white text-2xl font-bold text-zinc-950">C</span>
        <span><strong className="block text-lg tracking-tight">CDC Suite</strong><span className="text-xs text-zinc-400">SynAppsSys Labs</span></span>
      </Link>
      <div className="mt-6 rounded-xl border border-zinc-700 bg-zinc-900 p-3">
        <p className="text-[10px] uppercase tracking-widest text-zinc-400">Empresa activa</p>
        <p className="mt-1 break-words text-sm font-semibold">{data.company}</p>
        <p className="mt-1 text-xs text-emerald-400">Acceso verificado</p>
      </div>
      <nav aria-label="Secciones del portal" className="mt-5 flex flex-wrap gap-2 pb-2 lg:flex-col">
        {portalAreas.map((name, i) => <Link key={name} href={href(name)} aria-current={area === name ? "page" : undefined}
          className={`flex min-h-11 shrink-0 items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-orange-400 ${area === name ? "bg-white text-zinc-950" : "text-zinc-300 hover:bg-zinc-800"}`}>
          <span aria-hidden="true" className={area === name ? "text-orange-600" : "text-zinc-500"}>{icons[i]}</span>{name}
        </Link>)}
      </nav>
      <div className="mt-4 border-t border-zinc-800 pt-4 lg:mt-auto">
        <p className="text-xs text-zinc-400">Piloto de consulta · SynAppsSys</p>
        <Link href="/inicio" className="mt-2 inline-flex min-h-11 items-center text-sm text-zinc-200 underline underline-offset-4">Abrir Cotiza</Link>
      </div>
    </aside>
    <div className="min-w-0">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-5 py-4 sm:px-8">
        <p className="text-sm text-zinc-500">Portal <span className="mx-2 text-zinc-300">/</span><strong className="font-medium text-zinc-900">{area}</strong></p>
        <div className="flex items-center gap-3"><span className="text-sm font-medium">{data.name}</span>{accountControl}
          <button type="button" className={button} disabled={pending} onClick={() => startTransition(() => router.refresh())}>{pending ? "Actualizando…" : "Actualizar lectura"}</button>
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] space-y-6 p-5 sm:p-8" aria-busy={pending}>
        <div><p className="text-xs font-semibold uppercase tracking-[.18em] text-orange-700">Centro de la suite</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{captions[area]}</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-600">Comercial, Fiscal e Inteligencia conservan la misma empresa y operación durante tu sesión.</p>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-950">
          <span><strong>Corte fiscal:</strong> {date(data.cutAt)}</span><span><strong>Lectura de CIMA y Cotiza:</strong> {date(data.readAt)}</span>
          <span>Actualizar consulta las fuentes; el corte de Digestor conserva su fecha.</span>
        </div>
        <section className={panel} aria-label="Filtro de operaciones">
          <nav aria-label="Estado de las operaciones" className="flex flex-wrap gap-2">
            {portalViews.map(view => {
              const candidates = portalOperations(data.operations, view.value);
              const nextId = candidates.some(o => o.id === selectedId) ? selectedId : candidates[0]?.id ?? null;
              return <Link key={view.value} href={href(area, nextId, view.value)} aria-current={listView === view.value ? "page" : undefined}
                className={`${button} ${listView === view.value ? "border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800" : "text-zinc-700"}`}>{view.label} <span className="ml-2 rounded-full border border-current px-2 text-xs">{candidates.length}</span></Link>;
            })}
          </nav>
          <p className="mt-3 text-xs leading-5 text-zinc-600">Las descartadas sin seguimiento fiscal salen de Activas. Historial conserva su evidencia y las cancelaciones; las descartadas con seguimiento fiscal aparecen en ambos listados. Los conteos usan el listado seleccionado.</p>
        </section>
        {area === "Inicio" ? <div className="grid gap-4 sm:grid-cols-3">
          {[{ label: "Operaciones del listado", value: operations.length, note: portalViews.find(view => view.value === listView)?.label },
            { label: "XML disponibles en CIMA", value: operations.filter(o => o.hasXml).length, note: "Documento localizado por UUID" },
            { label: "Cancelaciones observadas", value: operations.filter(o => o.cancelled).length, note: "Se conservan en el recorrido" }].map(k =>
            <div className={panel} key={k.label}><p className="text-sm text-zinc-500">{k.label}</p><p className="mt-3 text-3xl font-semibold">{k.value}</p><p className="mt-2 text-xs text-zinc-500">{k.note}</p></div>)}
        </div> : null}
        <section className={panel} aria-label="Contexto de la operación">
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
            <div className="w-full min-w-0 flex-1 sm:w-auto"><label htmlFor="portal-operation" className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Operación del listado</label>
              <select id="portal-operation" value={selected?.id ?? ""} onChange={event => router.push(href(area, event.target.value))}
                className="mt-2 min-h-12 w-full min-w-0 rounded-xl border border-zinc-300 bg-white px-3 text-sm font-semibold focus:outline-2 focus:outline-orange-500">
                {!selected ? <option value="">Selecciona una operación</option> : null}
                {operations.map(o => <option key={o.id} value={o.id}>{o.number} · {o.client}</option>)}
              </select>
              {selected ? <p className="mt-2 break-words text-sm text-zinc-600">{selected.subject}</p> : null}
            </div>
            {selected ? <div className="w-full shrink-0 sm:w-auto"><OperationBadges operation={selected} /><p className="mt-3 text-lg font-semibold sm:text-right">{amount(selected.total, selected.currency)}</p><p className="text-xs text-zinc-500 sm:text-right">Total fiscal del corte</p></div> : null}
          </div>
          {historicalSelection ? <p role="status" className="mt-4 text-sm text-zinc-700">{historicalSelection.number} no pertenece a este listado. Conserva su recorrido en {" "}<Link href={href(area, historicalSelection.id, otherView)} className="font-semibold underline">{otherView === "historial" ? "Descartadas / Historial" : "Activas"}</Link>.</p>
            : selectedId && !selected ? <p role="alert" className="mt-4 text-sm text-rose-800">Esta operación no está disponible para tu sesión. Selecciona una de la lista.</p> : null}
          {selected && commercialClosure(selected) && selected.fiscalAttention !== "none" ? <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950">Propuesta {commercialClosure(selected)?.toLowerCase()}. Se conserva en Activas por {selected.fiscalAttention === "document" ? "un documento fiscal vinculado" : "una revisión fiscal pendiente"}. Esto no acredita deuda ni cobro.</p> : null}
          {selected ? <ol aria-label="Recorrido de la operación" className="mt-5 grid gap-3 border-t border-zinc-100 pt-5 sm:grid-cols-3">
            {[{ name: "Comercial", detail: selected.number }, { name: "Fiscal", detail: selected.fiscalStatus }, { name: "Inteligencia", detail: selected.stage }].map((step, i) =>
              <li key={step.name}><Link href={href(step.name as PortalArea)} className="flex min-h-14 items-center gap-3 rounded-xl bg-zinc-50 px-3 py-2 hover:bg-zinc-100"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-zinc-900 text-xs font-semibold text-white">{i+1}</span><span className="min-w-0"><strong className="block text-sm">{step.name}</strong><span className="block break-words text-xs text-zinc-500">{step.detail}</span></span></Link></li>)}
          </ol> : null}
        </section>
        {selected?.issues.length ? <aside role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900"><strong>Requiere revisión</strong><ul className="mt-2 list-disc space-y-1 pl-5">{selected.issues.map(issue => <li key={issue}>{issue}</li>)}</ul></aside> : null}
        {area === "Inicio" ? <section className={panel}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Operaciones de la suite</h2><span className="text-xs text-zinc-500">{issues} con diferencias por revisar</span></div>
          <div className="divide-y divide-zinc-100">{operations.map(o => <Link key={o.id} href={href("Comercial", o.id)} className="flex min-h-20 flex-wrap items-center justify-between gap-3 rounded-lg py-4 hover:bg-zinc-50">
            <div className="min-w-0 flex-1"><strong className="text-sm">{o.number}</strong><p className="break-words text-sm text-zinc-700">{o.client}</p><p className="mt-1 text-xs text-zinc-500">{o.purpose} · {o.stage}</p>{commercialClosure(o) && o.fiscalAttention !== "none" ? <p className="mt-1 text-xs text-amber-900">Conservada por seguimiento fiscal</p> : null}</div><OperationBadges operation={o} /><span className="text-sm font-medium">{amount(o.total, o.currency)}</span>
          </Link>)}</div>
          {!operations.length ? <p className="text-sm text-zinc-600">No hay operaciones en este listado. Puedes consultar Historial o Todas.</p> : null}
        </section> : null}
        {area === "Comercial" && selected ? <section className={panel}>
          <h2 className="text-lg font-semibold">Propuesta y oportunidad</h2><p className="mt-2 text-sm text-zinc-500">Estado comercial leído de Cotiza en esta consulta.</p>
          <dl className="mt-5 grid gap-5 sm:grid-cols-2"><Field label="Propuesta" value={selected.number} /><Field label="Cliente" value={selected.client} /><Field label="Estado" value={selected.commercialStatus} /><Field label="Resultado" value={selected.outcome} /><Field label="Asunto" value={selected.subject} /><Field label="Tipo de operación" value={selected.purpose} /></dl>
          <div className="mt-6 flex flex-wrap gap-3"><Link className={button} href={`/propuestas?proposalId=${encodeURIComponent(selected.id)}`}>Abrir propuesta en Cotiza</Link>{selected.opportunityId ? <Link className={button} href={`/oportunidades/${encodeURIComponent(selected.opportunityId)}`}>Abrir oportunidad</Link> : null}</div>
        </section> : null}
        {area === "Fiscal" && selected ? <section className={panel}>
          <h2 className="text-lg font-semibold">Documento fiscal</h2><p className="mt-2 text-sm text-zinc-500">Evidencia de Digestor al {date(data.cutAt)}.</p>
          <dl className="mt-5 grid gap-5 sm:grid-cols-2"><Field label="Estado en la evidencia" value={selected.fiscalStatus} /><Field label="Método de pago" value={selected.method} /><Field label="UUID" value={selected.uuid} /><Field label="Borrador de Digestor" value={selected.draftId} /><Field label="Total fiscal" value={amount(selected.total, selected.currency)} /><Field label="Estado observado en CIMA" value={selected.cimaStatus} /></dl>
          <p className="mt-5 rounded-xl bg-zinc-50 p-4 text-sm leading-6 text-zinc-600">{selected.cancelled ? "La cancelación permanece visible para conservar la historia de la operación. " : ""}El método PUE o PPD no acredita por sí mismo un pago. Esta consulta no determina el saldo ni la cobertura de complementos.</p>
        </section> : null}
        {area === "Inteligencia" && selected ? <section className={panel}>
          <h2 className="text-lg font-semibold">Presencia del documento en CIMA</h2><p className="mt-2 text-sm text-zinc-500">La consulta busca el UUID de esta operación dentro de SynAppsSys.</p>
          <dl className="mt-5 grid gap-5 sm:grid-cols-2"><Field label="Evidencia disponible" value={selected.stage} /><Field label="XML localizado" value={selected.hasXml ? "Sí" : "No localizado"} /><Field label="Total del documento en CIMA" value={amount(selected.cimaTotal, selected.cimaCurrency)} /><Field label="Estado observado" value={selected.cimaStatus} /><Field label="Fecha de observación del estado" value={date(selected.statusCheckedAt)} /><Field label="UUID de la operación" value={selected.uuid} /></dl>
          <p className="mt-5 rounded-xl bg-zinc-50 p-4 text-sm leading-6 text-zinc-600">Los documentos cancelados se muestran como evidencia histórica. Este panel no calcula ingresos ni cobros a partir del total fiscal.</p>
        </section> : null}
        {area === "Administración" ? <section className={panel}>
          <h2 className="text-lg font-semibold">Acceso de este piloto</h2><dl className="mt-5 grid gap-5 sm:grid-cols-2"><Field label="Empresa" value={data.company} /><Field label="Perfil de Cotiza" value={data.role} /><Field label="Permiso del portal" value="Consulta de operaciones vinculadas" /><Field label="Acceso a CIMA" value="Delegación explícita con membresía activa" /></dl>
          <p className="mt-5 text-sm leading-6 text-zinc-600">La consulta verifica la cuenta y empresa de Cotiza, el permiso del portal y la membresía activa de CIMA. El acceso directo a las aplicaciones conserva su configuración actual.</p>
          <Link className={`${button} mt-5`} href="/configuracion">Administrar Cotiza</Link>
        </section> : null}
        {selected && area !== "Administración" ? <section className={panel}><h2 className="text-lg font-semibold">Historia de la operación</h2><p className="mt-1 text-xs text-zinc-500">Eventos contenidos en el corte fiscal.</p>
          <ol className="mt-5 space-y-4">{selected.events.map((event, i) => <li key={`${event.time}:${i}`} className="flex gap-3"><span aria-hidden="true" className="mt-1 h-2 w-2 shrink-0 rounded-full bg-orange-500" /><div><p className="text-sm font-medium">{event.event}</p><p className="text-xs text-zinc-500">{event.system} · {date(event.time)}</p></div></li>)}</ol>
        </section> : null}
        <details className="rounded-xl border border-zinc-200 bg-white p-4 text-xs text-zinc-500"><summary className="cursor-pointer font-medium text-zinc-700">Alcance y procedencia</summary>
          <p className="mt-3 leading-5">Este piloto incluye las operaciones del corte verificado, más la lectura actual de sus referencias en Cotiza y CIMA. No representa todo el universo de facturas. La recepción automática y la conciliación bancaria no están acreditadas por esta vista.</p>
          <p className="mt-2 break-all">Huella del corte: {data.hash}</p>
        </details>
      </main>
    </div>
  </div>;
}
