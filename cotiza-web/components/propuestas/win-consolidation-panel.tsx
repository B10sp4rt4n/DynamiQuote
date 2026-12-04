"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { mexicoCalendarDate } from "@/lib/domain/commercial-close-date";
import { isSatisfied, minimumDecisionEvidenceLength, type WinAction, type WinView } from "@/lib/domain/won-consolidation";
import { CUSTOMER_CONFIRMATION_CHANNELS, type CustomerConfirmationInput } from "@/lib/domain/customer-confirmation";
import { customerEmailPreviewSchema, type CustomerEmailPreview } from "@/lib/domain/customer-email";
import { CustomerEmailSummary } from "./customer-email-summary";
type EmailFormValues = { confirmedBy: string; contact: string; acceptedOn: string; evidence: string };
const STATES: Record<WinView["state"], string> = {
  not_accepted: "Aceptación pendiente", pending: "Aceptada · pendiente de consolidación", blocked: "Aceptada · requiere corrección",
  evidence_pending: "Respaldo escrito pendiente",
  stale: "Documento modificado · requiere nueva aceptación", consolidated: "Ganada consolidada", legacy: "Ganada · cierre previo conservado", cancelled: "Aceptación retirada",
};
function date(value: string) { return new Date(value).toLocaleString("es-MX", { timeZone: "America/Mexico_City" }); }
function PurchaseOrderFields({ file, number, disabled, onFile, onNumber }: {
  file: File | null; number: string; disabled: boolean; onFile: (file: File | null) => void; onNumber: (number: string) => void;
}) {
  return <fieldset disabled={disabled} className="space-y-3 rounded-lg border border-zinc-400 bg-zinc-50 p-4 text-zinc-900">
    <legend className="px-1 font-semibold">Orden de compra del cliente (PO) · opcional</legend>
    <p className="text-sm text-zinc-700">Adjunta la PO si el cliente la emite. Puedes conservarla junto con el correo o mensaje de aceptación y agregarla más adelante.</p>
    <label className="block text-sm font-medium">Archivo de orden de compra (PO)
      <input key={file ? "selected" : "empty"} type="file" accept=".pdf,.png,.jpg,.jpeg" aria-label="Archivo de orden de compra (PO)"
        onChange={event => onFile(event.target.files?.[0] ?? null)} className="mt-1 block w-full rounded-lg border border-zinc-500 bg-white p-2 text-zinc-900 file:mr-3 file:rounded file:border-0 file:bg-blue-800 file:px-3 file:py-2 file:font-medium file:text-white" /></label>
    <p className="text-sm text-zinc-700">PDF, PNG o JPG. Máximo 3 MB por archivo y 4 MB en conjunto al adjuntar también otro respaldo.</p>
    {file ? <>
      <p aria-live="polite" className="break-all text-sm font-medium">PO seleccionada: {file.name}</p>
      <label className="block text-sm font-medium">Número de PO (opcional)
        <input maxLength={100} value={number} onChange={event => onNumber(event.target.value)} className="mt-1 block w-full rounded-lg border border-zinc-500 bg-white p-2 text-zinc-900" /></label>
      <button type="button" onClick={() => onFile(null)} className="min-h-11 rounded-lg border border-zinc-500 bg-white px-3 py-2 text-sm">Quitar PO seleccionada</button>
    </> : null}
  </fieldset>;
}
export function WinConsolidationPanel({ proposalId, tenantId }: { proposalId: string; tenantId?: string }) {
  const router = useRouter();
  const decisionHelpId = useId();
  const [view, setView] = useState<WinView | null>(null), [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const [acceptedOn, setAcceptedOn] = useState(mexicoCalendarDate(new Date())), [evidence, setEvidence] = useState("");
  const [confirmation, setConfirmation] = useState<CustomerConfirmationInput>({ channel: "email", confirmedBy: "", contact: "" });
  const [file, setFile] = useState<File | null>(null);
  const [purchaseOrderFile, setPurchaseOrderFile] = useState<File | null>(null), [purchaseOrderNumber, setPurchaseOrderNumber] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const emailRequest = useRef<AbortController | null>(null);
  const appliedEmail = useRef<{ before: EmailFormValues; after: EmailFormValues } | null>(null);
  const [emailPreview, setEmailPreview] = useState<CustomerEmailPreview | null>(null);
  const [emailLoading, setEmailLoading] = useState(false), [emailError, setEmailError] = useState<string | null>(null);
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [reload, setReload] = useState(0);
  useEffect(() => () => emailRequest.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/proposals/${encodeURIComponent(proposalId)}/consolidation`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "No se pudo cargar el circuito");
        if (tenantId && body.tenantId !== tenantId) throw new Error("La empresa activa cambió. Recarga");
        if (!controller.signal.aborted) {
          setView(body as WinView); setUncertain(false);
          if (body.state === "evidence_pending" && body.case) {
            setAcceptedOn(body.case.acceptedOn);
            setConfirmation({ channel: "email", confirmedBy: body.case.customerConfirmation?.confirmedBy ?? "", contact: body.case.customerConfirmation?.contact ?? "" });
          }
        }
      }).catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "No se pudo cargar el circuito"); });
    return () => controller.abort();
  }, [proposalId, tenantId, reload]);
  function clearEmailAutofill() {
    emailRequest.current?.abort(); setEmailLoading(false); setEmailPreview(null); setEmailError(null);
    const values: EmailFormValues = { confirmedBy: confirmation.confirmedBy, contact: confirmation.contact, acceptedOn, evidence };
    const applied = appliedEmail.current;
    if (applied) {
      for (const key of ["confirmedBy", "contact", "acceptedOn", "evidence"] as const) {
        if (values[key] === applied.after[key]) values[key] = applied.before[key];
      }
      setConfirmation(current => ({ ...current, confirmedBy: values.confirmedBy, contact: values.contact }));
      setAcceptedOn(values.acceptedOn); setEvidence(values.evidence);
    }
    appliedEmail.current = null;
    return values;
  }
  async function selectEvidenceFile(selected: File | null) {
    const baseline = clearEmailAutofill();
    if (selected && selected.size > 3 * 1024 * 1024) { setError("El archivo debe ocupar como máximo 3 MB."); setFile(null); return; }
    if (selected && selected.size + (purchaseOrderFile?.size ?? 0) > 4 * 1024 * 1024) { setError("Los archivos juntos deben ocupar como máximo 4 MB. Puedes agregar la PO después de registrar la aceptación."); setFile(null); return; }
    setFile(selected); setError(null);
    if (!selected || confirmation.channel !== "email" || !selected.name.toLowerCase().endsWith(".eml") || !view) return;
    const controller = new AbortController(); emailRequest.current = controller; setEmailLoading(true);
    try {
      const form = new FormData(); form.set("data", JSON.stringify({ action: "preview-email" })); form.set("file", selected);
      const response = await fetch(`/api/proposals/${encodeURIComponent(proposalId)}/consolidation/email-preview`, {
        method: "POST", headers: { "X-Tenant-Context": view.tenantId }, body: form, signal: controller.signal,
      });
      const body = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(body.error ?? "No se pudo leer el correo. Vuelve a adjuntar el original .eml.");
      if (body.tenantId !== view.tenantId || body.proposalId !== proposalId) throw new Error("La empresa o propuesta activa cambió. Recarga antes de continuar.");
      const preview = customerEmailPreviewSchema.parse(body);
      const filled = { confirmedBy: preview.email.senderName ?? preview.email.senderEmail ?? "", contact: preview.email.senderEmail ?? "",
        acceptedOn: preview.acceptedOn ?? "", evidence: preview.suggestedEvidence };
      appliedEmail.current = { before: baseline, after: filled };
      setConfirmation(current => ({ ...current, confirmedBy: filled.confirmedBy, contact: filled.contact }));
      setAcceptedOn(filled.acceptedOn); setEvidence(filled.evidence); setEmailPreview(preview);
    } catch (err) {
      if (!controller.signal.aborted) setEmailError(err instanceof Error ? err.message : "No se pudo leer el correo");
    } finally { if (!controller.signal.aborted) setEmailLoading(false); }
  }
  async function submit(input: WinAction) {
    if (!view || busy || uncertain) return;
    setBusy(true); setError(null);
    try {
      const multipart = (input.action === "accept" && (file || purchaseOrderFile)) || (input.action === "attach-purchase-order" && purchaseOrderFile) ? new FormData() : null;
      if (multipart) {
        multipart.set("data", JSON.stringify(input));
        if (input.action === "accept" && file) multipart.set("file", file);
        if (purchaseOrderFile) multipart.set("purchaseOrderFile", purchaseOrderFile);
      }
      const response = await fetch(`/api/proposals/${encodeURIComponent(proposalId)}/consolidation`, {
        method: "POST", headers: { ...(!multipart ? { "Content-Type": "application/json" } : {}), "X-Tenant-Context": view.tenantId }, body: multipart ?? JSON.stringify(input),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "No se pudo guardar");
      setView({ ...body, document: view.document }); setDecisionNotes({});
      if (input.action === "accept") {
        setFile(null); setEvidence("");
        setEmailPreview(null); appliedEmail.current = null;
        if (body.state === "evidence_pending") setConfirmation(current => ({ ...current, channel: "email" }));
      }
      if (input.action === "accept" || input.action === "attach-purchase-order") { setPurchaseOrderFile(null); setPurchaseOrderNumber(""); }
      window.dispatchEvent(new Event("cotiza:approval-requests-changed")); router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo confirmar el guardado"); setUncertain(true);
    } finally { setBusy(false); }
  }
  function accept(event: FormEvent) {
    event.preventDefault();
    if (emailLoading || (file && confirmation.channel === "email" && file.name.toLowerCase().endsWith(".eml") && !emailPreview)) return;
    if (view) void submit({ action: "accept", expectedRevision: view.case?.revision ?? 0, expectedPolicyRevision: view.policy.revision, acceptedOn, evidence,
      confirmation: { ...confirmation, ...(emailPreview ? { emailSourceHash: emailPreview.email.sha256 } : {}) },
      ...(purchaseOrderFile ? { purchaseOrder: { number: purchaseOrderNumber } } : {}) });
  }
  function selectPurchaseOrderFile(selected: File | null) {
    if (selected && (selected.size < 1 || selected.size > 3 * 1024 * 1024 || !/\.(pdf|png|jpe?g)$/i.test(selected.name))) {
      setError("Adjunta la orden de compra en PDF, PNG o JPG de hasta 3 MB."); setPurchaseOrderFile(null); return;
    }
    if (selected && selected.size + (file?.size ?? 0) > 4 * 1024 * 1024) { setError("Los archivos juntos deben ocupar como máximo 4 MB. Puedes agregar la PO después de registrar la aceptación."); setPurchaseOrderFile(null); return; }
    setError(null); setPurchaseOrderFile(selected);
  }
  const disabled = busy || uncertain;
  const readingEmail = emailLoading || Boolean(file && confirmation.channel === "email" && file.name.toLowerCase().endsWith(".eml") && !emailPreview);
  const editingDisabled = disabled || emailLoading;
  const evidenceRequired = view?.state === "evidence_pending" ? view.case?.customerEvidenceRequired : view?.policy.customerEvidenceRequired;
  return <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-zinc-900 [color-scheme:light]" aria-label="Consolidación de ganada">
    <h2 className="text-lg font-semibold text-zinc-900">Consolidación de ganada</h2>
    {busy ? <p role="status" className="text-sm font-medium text-blue-950">Guardando cambios…</p> : null}
    {uncertain ? <p role="status" className="text-sm font-medium text-amber-950">Las acciones están deshabilitadas porque no se pudo confirmar el guardado. Pulsa «Recargar autorizaciones» para consultar el estado antes de continuar.</p> : null}
    {!view && !error ? <p role="status">Consultando autorizaciones…</p> : null}
    {view ? <>
      <p role="status" className="font-medium text-blue-950">{STATES[view.state]}</p>
      <p className="text-sm text-zinc-700">La aceptación del cliente abre las validaciones de tu empresa. Los KPIs de ganadas se actualizan al consolidar.</p>
      {view.document ? <div className="break-words rounded-lg border border-blue-300 bg-white p-4 text-sm text-zinc-800">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-600">Cuenta</p>
        <h3 className="mt-1 text-xl font-bold text-zinc-950">{view.document.customer ?? "Cuenta por confirmar"}</h3>
        <p className="mt-2 text-base font-semibold text-zinc-900">{view.document.projectName || view.document.quoteName || "Proyecto sin nombre"}</p>
        <p className="mt-2 font-semibold">{view.document.proposalNumber ?? "Folio por confirmar"}{view.document.opportunityNumber ? ` · ${view.document.opportunityNumber}` : ""}</p>
        <p className="mt-2">{view.document.amount !== null && view.document.currency ? `${view.document.amount.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${view.document.currency} antes de IVA` : "Importe o moneda por confirmar"}</p>
        {view.document.quoteId ? <span className="mt-1 block text-xs text-zinc-600">{view.document.quoteName || "Cotización vinculada"}{view.document.quoteVersion ? ` · Revisión ${view.document.quoteVersion}` : ""}</span> : null}
      </div> : null}
      {view.case ? <div className="break-words rounded-lg bg-white p-3 text-sm text-zinc-800">
        <p>Aceptación: {view.case.acceptedOn} · registrada {date(view.case.acceptedAt)} por {view.people?.[view.case.acceptedBy] ?? "Responsable registrado"}.</p>
        {view.case.customerConfirmation ? <>
          <p className="mt-1 font-medium">{view.case.customerConfirmation.channel === "verbal" ? "Respaldo escrito pendiente · confirmación verbal" : CUSTOMER_CONFIRMATION_CHANNELS[view.case.customerConfirmation.channel]}</p>
          <p>Confirmó: {view.case.customerConfirmation.confirmedBy}{view.case.customerConfirmation.contact ? ` · ${view.case.customerConfirmation.contact}` : ""}.</p>
          {view.case.customerConfirmation.email ? <CustomerEmailSummary email={view.case.customerConfirmation.email} /> : null}
          {view.case.customerConfirmation.attachment && view.case.customerConfirmation.attachment.id !== view.case.purchaseOrder?.attachment.id ? <a className="mt-2 inline-block break-all font-medium text-blue-800 underline"
            href={`/api/proposals/${encodeURIComponent(proposalId)}/consolidation/evidence/${encodeURIComponent(view.case.customerConfirmation.attachment.id)}`}>Descargar respaldo: {view.case.customerConfirmation.attachment.filename}</a> : null}
        </> : null}
        {view.case.acceptanceEvidence ? <p className="mt-1 whitespace-pre-wrap">{view.case.customerConfirmation?.channel === "verbal" ? "Notas" : "Confirmación registrada"}: {view.case.acceptanceEvidence}</p> : null}
        <p className="mt-1">Política aplicada: revisión {view.case.policyRevision}. {view.requirements.filter(r => isSatisfied(r.decision)).length} de {view.requirements.length} autorizaciones completas.</p>
        {view.case.consolidatedAt ? <p className="mt-1">Consolidación: {date(view.case.consolidatedAt)}.</p> : null}
      </div> : null}
      {view.case?.purchaseOrder ? <div className="space-y-2 break-words rounded-lg border border-blue-300 bg-white p-4 text-zinc-900">
        <h3 className="font-semibold">Orden de compra del cliente (PO){view.case.purchaseOrder.number ? ` · ${view.case.purchaseOrder.number}` : ""}</h3>
        <a className="inline-block min-h-11 break-all py-2 font-medium text-blue-800 underline" href={`/api/proposals/${encodeURIComponent(proposalId)}/consolidation/evidence/${encodeURIComponent(view.case.purchaseOrder.attachment.id)}`}>Descargar PO: {view.case.purchaseOrder.attachment.filename}</a>
        <p className="text-sm text-zinc-700">Registrada {date(view.case.purchaseOrder.recordedAt)}.</p>
      </div> : null}
      {view.canRecordAcceptance ? <form className="space-y-4 rounded-lg bg-white p-4 text-zinc-900" onSubmit={accept}>
        <h3 className="font-semibold text-zinc-950">¿Con qué evidencia cuentas para respaldar que el cliente aceptó esta propuesta?</h3>
        <p className="text-sm text-zinc-700">Puedes adjuntar un archivo, pegar el mensaje de confirmación o hacer ambas cosas.</p>
        <label className="block text-sm font-medium">Medio de confirmación
          <select value={confirmation.channel} disabled={disabled} onChange={e => { clearEmailAutofill(); setConfirmation(current => ({ ...current, channel: e.target.value as CustomerConfirmationInput["channel"] })); setFile(null); if (e.target.value === "verbal") { setPurchaseOrderFile(null); setPurchaseOrderNumber(""); } }} className="mt-1 block w-full rounded-lg border border-zinc-500 bg-white p-2 text-zinc-900">
            {Object.entries(CUSTOMER_CONFIRMATION_CHANNELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        {confirmation.channel !== "verbal" && confirmation.channel !== "purchase_order" ? <div className="space-y-3 rounded-lg border border-zinc-400 bg-zinc-50 p-4 text-zinc-900">
          <h4 className="font-semibold">Adjuntar archivo de correo o respaldo</h4>
          <p className="text-sm text-zinc-700">Correo original <strong>.eml</strong>, PDF o captura PNG/JPG. Máximo 3 MB.</p>
          {confirmation.channel === "email" ? <p className="text-sm text-zinc-700">Al adjuntar un .eml se completan el remitente, la fecha de envío y el texto de la respuesta con su contexto.</p> : null}
          <input ref={fileInput} key={`${confirmation.channel}:${file === null ? "empty" : "selected"}`} type="file" accept=".pdf,.png,.jpg,.jpeg,.eml" disabled={disabled} hidden aria-label="Archivo de respaldo del cliente"
            onChange={e => void selectEvidenceFile(e.target.files?.[0] ?? null)} />
          <button type="button" disabled={disabled} onClick={() => { if (fileInput.current) { fileInput.current.value = ""; fileInput.current.click(); } }}
            className="min-h-11 rounded-lg bg-blue-800 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 disabled:opacity-60">
            {confirmation.channel === "email" ? "Adjuntar archivo de correo" : "Adjuntar respaldo"}
          </button>
          <p aria-live="polite" className="break-all text-sm font-medium text-zinc-900">{file ? `Archivo seleccionado: ${file.name}` : "Ningún archivo seleccionado."}</p>
          {emailLoading ? <p role="status" className="font-medium text-blue-950">Leyendo remitente, fecha y respuesta del correo…</p> : null}
          {emailError ? <p role="alert" className="font-medium text-rose-800">{emailError}</p> : null}
          {emailPreview ? <CustomerEmailSummary email={emailPreview.email} /> : null}
          {file ? <button type="button" disabled={disabled} onClick={() => { clearEmailAutofill(); setFile(null); }} className="min-h-11 rounded-lg border border-zinc-500 bg-white px-3 py-2 text-sm text-zinc-900">Quitar archivo</button> : null}
          <p className="text-xs text-zinc-700">El archivo se guardará al registrar la aceptación. También puedes pegar el texto de confirmación en el campo de abajo.</p>
        </div> : null}
        {confirmation.channel !== "verbal" ? <PurchaseOrderFields file={purchaseOrderFile} number={purchaseOrderNumber} disabled={editingDisabled} onFile={selectPurchaseOrderFile} onNumber={setPurchaseOrderNumber} /> : null}
        <label className="block text-sm font-medium">¿Quién confirmó por parte del cliente?
          <input required minLength={2} maxLength={200} value={confirmation.confirmedBy} disabled={editingDisabled} onChange={e => setConfirmation({ ...confirmation, confirmedBy: e.target.value })} className="mt-1 block w-full rounded-lg border border-zinc-500 bg-white p-2 text-zinc-900" /></label>
        <label className="block text-sm font-medium">Correo o teléfono del contacto (opcional)
          <input maxLength={300} value={confirmation.contact} disabled={editingDisabled} onChange={e => setConfirmation({ ...confirmation, contact: e.target.value })} className="mt-1 block w-full rounded-lg border border-zinc-500 bg-white p-2 text-zinc-900" /></label>
        <label className="block text-sm font-medium">Fecha de aceptación del cliente
          <input type="date" required max={mexicoCalendarDate(new Date())} value={acceptedOn} disabled={editingDisabled}
            onChange={e => setAcceptedOn(e.target.value)} className="mt-1 block max-w-full rounded-lg border border-zinc-500 bg-white p-2 text-zinc-900" /></label>
        {emailPreview ? <p className="text-xs text-zinc-700">Se completó con la fecha de envío. Puedes ajustar la fecha de aceptación; la fecha original del correo se conserva por separado.</p> : null}
        <label className="block text-sm font-medium">{confirmation.channel === "verbal" ? "Notas de la confirmación verbal (opcional)" : "Pega la confirmación o los mensajes relevantes"}
          <textarea required={confirmation.channel !== "verbal" && !file && !(confirmation.channel === "purchase_order" && purchaseOrderFile)} minLength={3} maxLength={20000} rows={5} value={evidence} disabled={editingDisabled} onChange={e => setEvidence(e.target.value)}
            placeholder="Incluye el mensaje y el contexto que identifica la propuesta, condiciones o versión aceptadas." className="mt-1 block w-full rounded-lg border border-zinc-500 bg-white p-2 text-zinc-900 placeholder:text-zinc-600" /></label>
        <p className="text-xs text-zinc-600">{emailPreview ? "Texto completado a partir del correo. Puedes revisarlo o ajustarlo; el mensaje original y sus datos se conservan en el respaldo." : "El texto pegado se registra como captura manual. Incluye el contexto si la respuesta del cliente solo dice «adelante»."}</p>
        <p className="text-xs text-zinc-600">{evidenceRequired && confirmation.channel === "verbal" ? "Se guardará con respaldo escrito pendiente. Esta empresa exige completarlo antes de consolidar como ganada." : (view.state === "evidence_pending" ? view.case?.rules.length : view.policy.rules.length) ? "Se aplicarán los requisitos de la política vigente según sus condiciones." : "Sin requisitos adicionales y con el respaldo exigido completo, registrar la aceptación consolidará la ganada de inmediato."}</p>
        <button disabled={disabled || readingEmail || !acceptedOn || confirmation.confirmedBy.trim().length < 2 || (view.state === "evidence_pending" && confirmation.channel === "verbal") || (confirmation.channel !== "verbal" && evidence.trim().length < 3 && !file && !(confirmation.channel === "purchase_order" && purchaseOrderFile))} className="min-h-11 rounded-lg bg-blue-800 px-4 py-2 font-medium text-white disabled:opacity-50">{view.state === "evidence_pending" ? "Completar respaldo del cliente" : "Registrar aceptación del cliente"}</button>
      </form> : null}
      {!view.canRecordAcceptance && view.canAttachPurchaseOrder ? <form className="space-y-3 rounded-lg bg-white p-4" onSubmit={event => {
        event.preventDefault(); if (purchaseOrderFile && view.case) void submit({ action: "attach-purchase-order", expectedRevision: view.case.revision, purchaseOrder: { number: purchaseOrderNumber } });
      }}>
        <PurchaseOrderFields file={purchaseOrderFile} number={purchaseOrderNumber} disabled={disabled} onFile={selectPurchaseOrderFile} onNumber={setPurchaseOrderNumber} />
        <p className="text-sm text-zinc-700">La PO se agrega al expediente y conserva la aceptación y las autorizaciones registradas.{view.case?.purchaseOrder ? " Al sustituirla, la versión anterior queda en el historial." : ""}</p>
        <button disabled={disabled || !purchaseOrderFile} className="min-h-11 rounded-lg bg-blue-800 px-4 py-2 font-medium text-white disabled:opacity-50">{view.case?.purchaseOrder ? "Sustituir PO del cliente" : "Guardar PO del cliente"}</button>
      </form> : null}
      {view.requirements.length ? <ul className="space-y-3">{view.requirements.map(rule => <li key={rule.id} className="min-w-0 break-words rounded-lg border border-zinc-200 bg-white p-3 text-sm">
        <h3 className="font-semibold text-zinc-950">{rule.label} · {rule.decision?.decision === "approved" ? "OK" : rule.decision?.decision === "waived" ? "Excepción autorizada" : rule.decision?.decision === "rejected" ? "Observado" : "Pendiente"}</h3>
        <p className="mt-1 text-zinc-700">Responsables: {[...rule.approverRoles.map(role => role === "user" ? "Usuarios de la empresa" : role), ...rule.approverUserIds.map(id => view.people?.[id] ?? "Persona designada")].join(", ")}. {rule.allowSelfApproval ? "Permite autorizar al propio vendedor." : "Requiere una persona distinta del vendedor."}</p>
        {rule.waitingFor.length ? <p className="mt-1 text-amber-900">Esperando: {rule.waitingFor.map(id => view.requirements.find(r => r.id === id)?.label ?? id).join(", ")}</p> : null}
        {rule.decision ? <p className="mt-2 whitespace-pre-wrap text-zinc-700">{view.people?.[rule.decision.actorId] ?? "Responsable registrado"} · {date(rule.decision.recordedAt)} · {rule.decision.evidence || "Sin evidencia requerida"}</p> : null}
        {(rule.canDecide || rule.canWaive) && !rule.waitingFor.length ? <div className="mt-3 space-y-2">
          <label className="block font-medium">Confirmación o motivo: {rule.label}{rule.canDecide ? rule.evidenceRequired ? " · escribe OK para aprobar" : " · opcional para dar OK" : " · obligatorio para autorizar excepción"}
            <textarea maxLength={2000} disabled={disabled} value={decisionNotes[rule.id] ?? ""} onChange={e => setDecisionNotes({ ...decisionNotes, [rule.id]: e.target.value })}
              aria-describedby={`${decisionHelpId}-${rule.id}`}
              placeholder={rule.canDecide ? "OK para aprobar. Para rechazar o autorizar una excepción, explica el motivo." : "Explica el motivo de la excepción."}
              className="mt-1 w-full rounded-lg border border-zinc-400 bg-white p-2 text-zinc-900 placeholder:text-zinc-600" /></label>
          <p id={`${decisionHelpId}-${rule.id}`} aria-live="polite" className="text-sm font-medium text-zinc-800">
            {rule.canDecide ? rule.evidenceRequired
              ? (decisionNotes[rule.id] ?? "").trim().length < minimumDecisionEvidenceLength("approved", rule.evidenceRequired)
                ? "Para habilitar «Dar OK», escribe OK o una confirmación breve."
                : "Confirmación lista para dar OK."
              : "Puedes dar OK sin escribir una nota. Para observar o rechazar, escribe un motivo de al menos 3 caracteres."
              : "Para autorizar una excepción, escribe un motivo de al menos 10 caracteres."}
          </p>
          <div className="flex flex-wrap gap-2">{(["approved", "rejected", "waived"] as const).filter(d => d === "waived" ? rule.canWaive : rule.canDecide).map(decision => <button type="button" key={decision}
            disabled={disabled || (decisionNotes[rule.id] ?? "").trim().length < minimumDecisionEvidenceLength(decision, rule.evidenceRequired)}
            aria-describedby={`${decisionHelpId}-${rule.id}`}
            onClick={() => void submit({ action: "decide", expectedRevision: view.case!.revision, ruleId: rule.id, decision, evidence: decisionNotes[rule.id] ?? "" })}
            className="min-h-11 rounded-lg border border-zinc-400 px-3 py-2 font-medium text-zinc-900 disabled:opacity-50">{decision === "approved" ? "Dar OK" : decision === "rejected" ? "Observar / rechazar" : "Autorizar excepción"}</button>)}</div>
        </div> : null}
      </li>)}</ul> : null}
      {view.canConsolidate ? <button type="button" disabled={disabled} onClick={() => void submit({ action: "consolidate", expectedRevision: view.case!.revision })}
        className="min-h-11 rounded-lg bg-emerald-800 px-4 py-2 font-semibold text-white disabled:opacity-50">Consolidar ganada</button> : null}
      {view.state === "consolidated" ? <div className="space-y-2 text-sm text-emerald-950"><p>Requisitos completos. Ganada consolidada.</p>
        {view.policy.procurementDraftsEnabled?<Link href={`/compras/propuestas/${encodeURIComponent(proposalId)}`} className="inline-block min-h-11 rounded-lg border border-emerald-400 bg-white px-4 py-3 font-medium underline">Ver requisición en Compras</Link>
          :<p>La preparación de requisiciones está desactivada para esta empresa.</p>}</div> : null}
      {view.canCancel ? <button type="button" disabled={disabled} onClick={() => void submit({ action: "cancel", expectedRevision: view.case!.revision })}
        className="min-h-11 rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-800 disabled:opacity-50">Retirar aceptación para corregir</button> : null}
      <Link href="/autorizaciones" className="block text-sm font-medium text-blue-800 underline">Ver autorizaciones de la empresa</Link>
    </> : null}
    {error ? <p role="alert" className="text-sm font-medium text-rose-800">{error}</p> : null}
    {(error || view) ? <button type="button" disabled={busy || emailLoading} onClick={() => { setView(null); setError(null); setDecisionNotes({}); setReload(reload + 1); }} className="min-h-11 rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-800">Recargar autorizaciones</button> : null}
  </section>;
}
