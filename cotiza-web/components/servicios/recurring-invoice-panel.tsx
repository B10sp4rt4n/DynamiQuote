"use client";
import {useEffect,useState} from 'react';
import type {RecurringInvoiceAction,RecurringInvoiceView} from '@/lib/domain/recurring-invoice';
import {RecurringInvoiceDelivery} from './recurring-invoice-delivery';
const button='min-h-11 rounded-lg border border-zinc-400 px-4 py-2 text-sm font-semibold disabled:opacity-50';
const labels={preparing:'Preparando prefactura',prepare_failed:'Prefactura pendiente de confirmar',discarded:'Prefactura retirada para editar el periodo',draft:'Prefactura lista para revisión',stamping:'Timbrado pendiente de confirmar',rejected:'Timbrado rechazado',stamped:'Factura timbrada'};
type Props={tenantId:string;agreementId:string;start:string;preparationRevision:number;approved:boolean;currency:string|null;locked:boolean;onChange:()=>void};
export function RecurringInvoicePanel({tenantId,agreementId,start,preparationRevision,approved,currency,locked,onChange}:Props){
 const [data,setData]=useState<RecurringInvoiceView|null>(null),[error,setError]=useState<string|null>(null),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[exchangeRate,setExchangeRate]=useState('');
 const endpoint=`/api/recurring-services/${encodeURIComponent(agreementId)}/invoice`,headers={'X-Tenant-Context':tenantId};
 useEffect(()=>{
  const abort=new AbortController();
  setData(null);setError(null);setUncertain(false);
  void fetch(`${endpoint}?${new URLSearchParams({start})}`,{headers:{'X-Tenant-Context':tenantId},cache:'no-store',signal:abort.signal})
   .then(async response=>{const result=await response.json();if(!response.ok)throw Error(result.error??'No se pudo consultar la factura');if(!abort.signal.aborted)setData(result);})
   .catch(failure=>{if(!abort.signal.aborted)setError(failure instanceof Error?failure.message:'Consulta pendiente');});
  return ()=>abort.abort();
 },[endpoint,start,tenantId]);
 async function load(){setBusy(true);setError(null);try{
  const response=await fetch(`${endpoint}?${new URLSearchParams({start})}`,{headers,cache:'no-store'}),result=await response.json();
  if(!response.ok)throw Error(result.error??'No se pudo consultar la factura');setData(result);setUncertain(false);
 }catch(failure){setError(failure instanceof Error?failure.message:'Consulta pendiente');}finally{setBusy(false);}}
 async function act(action:RecurringInvoiceAction){setBusy(true);setError(null);try{
  const response=await fetch(endpoint,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(action)}),result=await response.json();
  if(!response.ok){setUncertain(true);throw Error(result.error??'Consulta el resultado antes de repetir');}
  setData(result);setUncertain(false);onChange();
 }catch(failure){setUncertain(true);setError(failure instanceof Error?failure.message:'Consulta el resultado antes de repetir');}finally{setBusy(false);}}
 const invoice=data?.invoice,blocked=busy||locked||uncertain||!data;
 const canPrepare=approved&&(!invoice||['draft','rejected','prepare_failed','discarded','preparing'].includes(invoice.status));
 const document=(type:'pdf'|'xml')=>`${endpoint}?${new URLSearchParams({start,document:type})}`;
 return <section aria-label="Facturar este periodo" className="space-y-3 rounded-lg border-2 border-blue-400 bg-blue-50 p-4 text-zinc-950">
  <h3 className="text-lg font-semibold">Facturar este periodo</h3>
  <p className="text-sm">Genera la prefactura desde el previo validado de este mes. Revísala antes de confirmar el timbrado.</p>
  {invoice?<p role="status" className="font-semibold">{labels[invoice.status]}{invoice.uuid?` · UUID: ${invoice.uuid}`:''}</p>:null}
  {!approved&&!invoice?<p className="text-sm">Primero guarda los ajustes y pulsa «Validar este previo».</p>:null}
  {error?<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3">{error}</p>:null}
  {invoice?.missingFields.length?<p className="text-sm text-amber-950">Por revisar: {invoice.missingFields.join(', ')}</p>:null}
  {currency==='USD'&&canPrepare?<label className="block">Tipo de cambio del día de emisión (MXN por USD)<input className="mt-1 min-h-11 w-full rounded-lg border border-zinc-400 bg-white px-3" inputMode="decimal" value={exchangeRate} onChange={e=>setExchangeRate(e.target.value)}/></label>:null}
  {invoice?.totals?<p>Subtotal: {invoice.totals.subtotal.toFixed(2)} · IVA: {invoice.totals.taxes.toFixed(2)} · <strong>Total: {invoice.totals.total.toFixed(2)} {invoice.currency}</strong></p>:null}
  <div className="flex flex-wrap items-center gap-3">
   <button type="button" className={button} disabled={busy} onClick={()=>void load()}>Actualizar estado de factura</button>
   {canPrepare?<button type="button" className={`${button} bg-blue-900 text-white`} disabled={blocked||currency==='USD'&&!exchangeRate.trim()} onClick={()=>void act({action:'prepare',start,expectedRevision:invoice?.revision??0,preparationRevision,...(currency==='USD'?{exchangeRate}: {})})}>{invoice?.draftId?'Regenerar prefactura':'Generar prefactura'}</button>:null}
   {invoice?.draftId?<a className="inline-flex min-h-11 items-center font-semibold text-blue-900 underline" href={document('pdf')} target="_blank" rel="noreferrer">{invoice.status==='stamped'?'Ver factura PDF':'Ver prefactura PDF'}</a>:null}
   {invoice?.status==='draft'&&invoice.readyToStamp?<button type="button" className={`${button} bg-zinc-900 text-white`} disabled={blocked||!approved} onClick={()=>{
    if(window.confirm('Vas a emitir un CFDI real de este periodo ante el SAT. ¿Confirmas el timbrado de la prefactura revisada?'))void act({action:'stamp',start,expectedRevision:invoice.revision,expectedDraftId:invoice.draftId!,confirm:true});
   }}>Timbrar factura</button>:null}
   {invoice?.status==='stamping'?<button type="button" className={button} disabled={busy||locked} onClick={()=>void act({action:'reconcile',start,expectedDraftId:invoice.draftId!})}>Consultar resultado del timbrado</button>:null}
   {invoice&&['draft','rejected','prepare_failed'].includes(invoice.status)?<button type="button" className={button} disabled={blocked} onClick={()=>void act({action:'reopen',start,expectedRevision:invoice.revision})}>Retirar prefactura para editar el periodo</button>:null}
   {invoice?.status==='stamped'?<a className="inline-flex min-h-11 items-center font-semibold text-blue-900 underline" href={document('xml')}>Descargar XML</a>:null}
  </div>
  {invoice?.draftId?<RecurringInvoiceDelivery key={`${tenantId}:${agreementId}:${start}`} tenantId={tenantId} agreementId={agreementId} start={start} stamped={invoice.status==='stamped'} disabled={blocked}/>:null}
  <p className="text-sm">La factura se conserva en este periodo del acuerdo. Emitirla no registra un pago ni envía correo.</p>
 </section>;
}
