"use client";
import {useEffect,useRef,useState} from 'react';
import type {InvoiceDeliveryView} from '@/lib/domain/recurring-invoice-delivery';

const button='min-h-11 rounded-lg border border-zinc-400 px-4 py-2 text-sm font-semibold disabled:opacity-50';
const statuses={sending:'Envío pendiente de confirmar',sent:'Envío aceptado por el proveedor de correo',failed:'Envío rechazado',unknown:'Resultado del envío sin confirmar'};
type Props={tenantId:string;agreementId:string;start:string;stamped:boolean;disabled:boolean};
export function RecurringInvoiceDelivery({tenantId,agreementId,start,stamped,disabled}:Props){
 const [open,setOpen]=useState(false),[data,setData]=useState<InvoiceDeliveryView|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const pending=useRef<AbortController|null>(null);
 const endpoint=`/api/recurring-services/${encodeURIComponent(agreementId)}/invoice/delivery`;
 useEffect(()=>()=>pending.current?.abort(),[]);
 async function load(){
  pending.current?.abort();const abort=new AbortController();pending.current=abort;setOpen(true);setBusy(true);setError(null);setData(null);
  try{const response=await fetch(`${endpoint}?${new URLSearchParams({start})}`,{headers:{'X-Tenant-Context':tenantId},cache:'no-store',signal:abort.signal}),result=await response.json();
   if(!response.ok)throw Error(result.error??'No se pudo consultar el destinatario');if(!abort.signal.aborted)setData(result);
  }catch(failure){if(!abort.signal.aborted)setError(failure instanceof Error?failure.message:'Consulta pendiente');}finally{if(!abort.signal.aborted)setBusy(false);}
 }
 async function send(){
  if(!data||data.blockedReason)return;const abort=new AbortController();pending.current=abort;setBusy(true);setError(null);
  try{const response=await fetch(endpoint,{method:'POST',headers:{'X-Tenant-Context':tenantId,'Content-Type':'application/json'},
    body:JSON.stringify({start,confirmationKey:data.confirmationKey,confirm:true}),signal:abort.signal}),result=await response.json();
   if(!response.ok)throw Error(result.error??'Consulta el registro antes de intentar otro envío');if(!abort.signal.aborted)setData(result);
  }catch(failure){if(!abort.signal.aborted){setData(null);setError(failure instanceof Error?failure.message:'Consulta el registro antes de intentar otro envío');}}
  finally{if(!abort.signal.aborted)setBusy(false);}
 }
 return <section aria-label="Envío de factura" className="space-y-3 border-t border-blue-300 pt-3">
  <button type="button" className={`${button} bg-blue-900 text-white`} disabled={disabled||busy||!stamped} onClick={()=>void load()}>Enviar factura al contacto</button>
  {!stamped?<p className="text-sm">El envío se habilita al timbrar la factura. Se enviarán el PDF y el XML al administrador asignado en esta cuenta.</p>:null}
  {open?<section aria-label="Revisar envío de factura" className="space-y-3 rounded-lg border border-zinc-400 bg-white p-4">
   <h4 className="font-semibold">Revisar destinatario y confirmar envío</h4>
   {busy?<p role="status">{data?'Enviando factura…':'Consultando registro de envío…'}</p>:null}
   {error?<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3">{error}</p>:null}
   {data?.recipient?<p><span className="font-semibold">Para: </span>{data.recipient.name} · {data.recipient.email}</p>:null}
   {data?.cc?.length?<p><span className="font-semibold">Copia para quien confirma el envío: </span>{data.cc.join(', ')}</p>:null}
   {data?.invoice?<p>Factura: <strong>{data.invoice.number}</strong> · Total: {data.invoice.total.toFixed(2)} {data.invoice.currency}<br/>Adjuntos: factura PDF y XML timbrado.</p>:null}
   {data?.message?<section aria-label="Vista previa del correo" className="space-y-2 rounded-lg border border-zinc-300 bg-zinc-50 p-3">
    <h5 className="font-semibold">{data.delivery?.status==='sent'?'Mensaje para el reenvío':'Mensaje que se enviará'}</h5>
    <p className="break-words text-sm"><strong>Asunto: </strong>{data.message.subject}</p>
    <p className="whitespace-pre-wrap break-words text-sm">{data.message.text}</p>
   </section>:null}
   {data?.delivery?<div role="status" className="rounded-lg bg-zinc-100 p-3 text-sm">
    <p className="font-semibold">{statuses[data.delivery.status]}</p>
    <p>{new Date(data.delivery.updatedAt).toLocaleString('es-MX',{timeZone:'America/Mexico_City'})} · {data.delivery.recipient.email}</p>
    {data.delivery.cc?.length?<p>CC registrada: {data.delivery.cc.join(', ')}</p>:null}
    {data.delivery.status==='sent'?<p>La aceptación del proveedor no confirma que el destinatario haya leído el correo.</p>:null}
    {data.delivery.message?<details><summary className="min-h-11 cursor-pointer py-2">Ver mensaje registrado en este envío</summary><p className="break-words">{data.delivery.message.subject}</p><p className="whitespace-pre-wrap break-words">{data.delivery.message.text}</p></details>:null}
   </div>:null}
   {data?.blockedReason?<p className="text-sm text-amber-950">{data.blockedReason}</p>:null}
   <div className="flex flex-wrap gap-3">
    {data&&!data.blockedReason?<button type="button" className={`${button} bg-blue-900 text-white`} disabled={busy||disabled} onClick={()=>void send()}>{data.delivery?.status==='sent'?'Confirmar reenvío':'Confirmar envío'}</button>:null}
    <button type="button" className={button} disabled={busy} onClick={()=>void load()}>Actualizar registro de envío</button>
    <button type="button" className={button} disabled={busy} onClick={()=>setOpen(false)}>Cerrar</button>
   </div>
  </section>:null}
 </section>;
}
