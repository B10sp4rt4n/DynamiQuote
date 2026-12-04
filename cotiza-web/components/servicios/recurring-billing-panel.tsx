"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { InvoiceFiscalState, RecurringBillingAction, RecurringBillingWorkspace } from "@/lib/domain/recurring-billing";
const button="min-h-11 rounded-lg border border-zinc-400 px-4 py-2 text-sm font-semibold disabled:opacity-50";
const input="mt-1 min-h-11 w-full rounded-lg border border-zinc-400 bg-white px-3 py-2 text-zinc-950";
const labels:Record<InvoiceFiscalState,string>={unverified:"Factura vinculada · vigencia por verificar",current:"Factura vinculada · vigente según última consulta",cancelled:"Factura cancelada · revisar reemplazo",cancellation_pending:"Cancelación pendiente · revisar",unavailable:"Vigencia no disponible · revisar"};
const day=(value:string)=>value.slice(0,10).split('-').reverse().join('/');
export function RecurringBillingPanel({tenantId,agreementId,revision,locked}:{tenantId:string;agreementId:string;revision:number;locked:boolean}) {
  const [data,setData]=useState<RecurringBillingWorkspace|null>(null),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
  const [error,setError]=useState<string|null>(null),[notice,setNotice]=useState<string|null>(null),[search,setSearch]=useState('');
  const [periodStart,setPeriodStart]=useState(''),[candidateId,setCandidateId]=useState(''),[evidence,setEvidence]=useState('');
  const [vatRate,setVatRate]=useState(''),[previewStart,setPreviewStart]=useState(''),[preview,setPreview]=useState<{url:string;start:string}|null>(null);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url);},[preview]);
  const url=`/api/recurring-services/${encodeURIComponent(agreementId)}/billing`,headers={'X-Tenant-Context':tenantId};
  async function load() {
    setBusy(true);setError(null);
    try {
      const response=await fetch(`${url}?${new URLSearchParams({q:search})}`,{headers,cache:'no-store'}),result=await response.json();
      if(!response.ok)throw Error(result.error??'No se pudo consultar la facturación');
      setData(result);setUncertain(false);setCandidateId('');
    }catch(failure){setData(null);setError(failure instanceof Error?failure.message:'Consulta pendiente');}
    finally{setBusy(false);}
  }
  async function act(action:RecurringBillingAction) {
    setBusy(true);setError(null);setNotice(null);
    try {
      const response=await fetch(url,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(action)}),result=await response.json();
      if(!response.ok){if(response.status>=500)setUncertain(true);if([401,403,404].includes(response.status))setData(null);throw Error(result.error??'No se pudo confirmar');}
      setData(result);setCandidateId('');setEvidence('');
      setNotice(action.action==='link'?'Factura vinculada al periodo; se conservó el documento original.':'Observación fiscal guardada con su fecha.');
    }catch(failure){if(failure instanceof TypeError||failure instanceof SyntaxError)setUncertain(true);setError(failure instanceof Error?failure.message:'Consulta el resultado antes de repetir');}
    finally{setBusy(false);}
  }
  const period=data?.periods.find(p=>p.start===periodStart),candidate=data?.candidates.find(c=>c.proposalId===candidateId);
  async function preparePreview() {
    setBusy(true);setError(null);setPreview(null);
    try {
      const response=await fetch(`/api/recurring-services/${encodeURIComponent(agreementId)}/preview?${new URLSearchParams({start:previewStart,vatRate})}`,{headers,cache:'no-store'});
      if(!response.ok){const result=await response.json();throw Error(result.error??'No se pudo preparar el previo');}
      if(!response.headers.get('content-type')?.startsWith('application/pdf'))throw Error('El servidor no devolvió un previo PDF');
      setPreview({url:URL.createObjectURL(await response.blob()),start:previewStart});
    }catch(failure){setError(failure instanceof Error?failure.message:'No se pudo preparar el previo');}
    finally{setBusy(false);}
  }
  const canLink=period&&(!period.invoice||period.invoice.fiscalState==='cancelled')&&candidate&&candidate.currency===period.currency&&candidate.subtotal===period.subtotal;
  return <section className="space-y-4 rounded-xl border border-zinc-300 bg-white p-4 text-zinc-950">
    <h2 className="text-xl font-semibold">Facturación por periodo</h2>
    <p className="text-sm text-zinc-700">Relaciona facturas ya emitidas con el mes que cubren. La fecha de emisión no determina el periodo. Esta conciliación conserva la venta original y no emite documentos ni envía correo.</p>
    <button type="button" className={button} disabled={busy} onClick={()=>void load()}>{uncertain?'Consultar resultado antes de repetir':data?'Actualizar facturación':'Ver facturación por periodo'}</button>
    {error?<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3">{error}</p>:null}
    {notice?<p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3">{notice}</p>:null}
    {data?<>
      <div className="space-y-2 rounded-lg border border-blue-300 bg-blue-50 p-3">
        <p className="font-semibold">Previo para revisión · sin timbrar y sin enviar</p>
        <label className="block">Periodo del previo<select aria-label="Periodo del previo" className={input} value={previewStart} onChange={e=>{setPreviewStart(e.target.value);setPreview(null);}}><option value="">Seleccionar periodo</option>{data.periods.map(p=><option key={p.start} value={p.start}>{day(p.start)} a {day(p.end)} · {p.subtotal} {p.currency}</option>)}</select></label>
        <label className="block">IVA propuesto para el previo<select aria-label="IVA propuesto para el previo" className={input} value={vatRate} onChange={e=>{setVatRate(e.target.value);setPreview(null);}}><option value="">Seleccionar para revisión</option><option value="0.16">IVA 16%</option><option value="0">IVA 0%</option></select></label>
        <p className="text-sm">Ver el previo no emite una factura ni autoriza su envío. Los datos y las claves fiscales se validan antes de facturar.</p>
        <button type="button" className={button} disabled={busy||uncertain||!previewStart||!vatRate} onClick={()=>void preparePreview()}>Preparar previo PDF</button>
        {preview?<a className="ml-3 inline-flex min-h-11 items-center font-semibold text-blue-900 underline" href={preview.url} target="_blank" rel="noreferrer">Abrir previo PDF del {day(preview.start)}</a>:null}
      </div>
      <p><strong>{data.totalLinked} de {data.totalPeriods}</strong> periodos con factura vinculada. {data.nextUnlinkedStart?`Primer periodo sin factura vinculada: ${day(data.nextUnlinkedStart)}.`:'Todos los periodos registrados tienen una factura vinculada.'}</p>
      <p className="text-sm text-zinc-700">Un vínculo no acredita pago ni confirma por sí solo la vigencia fiscal. «Revisar vigencia» lee la evidencia ya guardada en el servicio fiscal; puede seguir pendiente una consulta actualizada.</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="mb-2 text-left">Últimos 120 periodos · las fechas de fin son exclusivas</caption><thead><tr>{['Periodo','Subtotal neto','Factura y vigencia','Acción'].map(t=><th key={t} className="p-2" scope="col">{t}</th>)}</tr></thead><tbody>{data.periods.map(p=><tr key={p.start} className="border-t border-zinc-200">
        <td className="p-2 whitespace-nowrap">{day(p.start)} a {day(p.end)}</td><td className="p-2 whitespace-nowrap">{p.subtotal} {p.currency}</td>
        <td className="p-2">{p.invoice?<><p className="font-semibold">{p.invoice.number||'Sin folio local'}</p><p className="max-w-xs break-all">{p.invoice.uuid}</p><p>{labels[p.invoice.fiscalState]}</p>{p.invoice.satCheckedAt?<p>Consulta: {p.invoice.satCheckedAt}</p>:null}<p>{p.invoice.historyCount} factura(s) en el historial</p><Link className="inline-flex min-h-11 items-center text-blue-800 underline" href={`/propuestas?proposalId=${encodeURIComponent(p.invoice.proposalId)}`}>Ver documento de origen</Link>{p.priorInvoices?.length?<details><summary className="cursor-pointer py-2">Ver vínculos anteriores · hasta 20</summary><ul className="space-y-2">{p.priorInvoices.map(previous=><li key={previous.uuid} className="max-w-xs break-all"><p>{previous.uuid}</p><Link className="inline-flex min-h-11 items-center text-blue-800 underline" href={`/propuestas?proposalId=${encodeURIComponent(previous.proposalId)}`}>Ver factura anterior</Link></li>)}</ul></details>:null}</>:<p>Sin factura vinculada</p>}</td>
        <td className="p-2">{p.invoice?<button type="button" className={button} disabled={busy||uncertain||locked} onClick={()=>void act({action:'refresh',linkId:p.invoice!.id,expectedRevision:revision})}>Revisar vigencia</button>:null}{!p.invoice||p.invoice.fiscalState==='cancelled'?<button type="button" className={`${button} mt-2`} disabled={busy||uncertain||locked} onClick={()=>{setPeriodStart(p.start);setCandidateId('');setEvidence('');}}>Elegir factura para {day(p.start)}</button>:null}</td>
      </tr>)}</tbody></table></div>
      {period?<fieldset disabled={busy||uncertain||locked} className="space-y-3 rounded-lg border border-zinc-400 p-4">
        <legend className="px-1 font-semibold">Vincular factura al periodo del {day(period.start)}</legend>
        <p>Subtotal esperado: <strong>{period.subtotal} {period.currency}</strong>. Se admite una factura completa por periodo. Las facturas que cubren varios periodos o una parte del servicio requieren conciliación separada.</p>
        {period.invoice?<p className="text-amber-950">Se conserva el UUID anterior y su cancelación. La nueva factura se agrega al historial del mismo periodo.</p>:null}
        <label className="block">Buscar factura por UUID o propuesta<input className={input} value={search} onChange={e=>setSearch(e.target.value)} maxLength={150}/></label><button type="button" className={button} onClick={()=>void load()}>Buscar facturas del cliente</button>
        {!data.candidates.length?<p>No hay facturas admisibles en esta búsqueda. Revisa el cliente, sus RFC y las facturas timbradas guardadas en Cotiza.</p>:null}{data.candidatesTruncated?<p>Se muestran hasta 50 facturas; afina la búsqueda.</p>:null}
        <label className="block">Factura existente del cliente<select aria-label="Factura existente del cliente" className={input} value={candidateId} onChange={e=>setCandidateId(e.target.value)}><option value="">Seleccionar factura</option>{data.candidates.map(c=><option key={c.proposalId} value={c.proposalId}>{c.number||c.uuid} · {c.subtotal} {c.currency} · {c.proposalId}</option>)}</select></label>
        {candidate?<p className="break-all">UUID: {candidate.uuid}. Emisión: {candidate.issuedAt||'Sin fecha disponible'}.</p>:null}
        {candidate&&!canLink?<p className="text-red-950">La moneda o el subtotal no coincide con este periodo.</p>:null}
        <label className="block">Evidencia del periodo que cubre la factura<textarea className={input} rows={2} maxLength={2000} value={evidence} onChange={e=>setEvidence(e.target.value)}/></label>
        <button type="button" className={`${button} bg-zinc-900 text-white`} disabled={!canLink||evidence.trim().length<3} onClick={()=>{if(candidate)void act({action:'link',expectedRevision:revision,start:period.start,end:period.end,proposalId:candidate.proposalId,expectedUuid:candidate.uuid,replacesId:period.invoice?.id??null,evidence});}}>Guardar vínculo de factura</button>
      </fieldset>:null}
    </>:null}
  </section>;
}
