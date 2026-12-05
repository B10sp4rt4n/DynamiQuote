"use client";
import {useEffect,useState} from 'react';
import {RecurringInvoicePanel} from './recurring-invoice-panel';
import {preparationSubtotal,type PreparationAction,type PreparationLine,type PreparationWorkspace,type PreparedPeriod,type PreparationPolicy} from '@/lib/domain/recurring-preparation';
const button='min-h-11 rounded-lg border border-zinc-400 px-4 py-2 text-sm font-semibold disabled:opacity-50';
const input='mt-1 min-h-11 w-full rounded-lg border border-zinc-400 bg-white px-3 py-2 text-zinc-950';
const day=(v:string)=>v.split('-').reverse().join('/');
const forms=[['03','03 · Transferencia electrónica'],['01','01 · Efectivo'],['04','04 · Tarjeta de crédito'],['28','28 · Tarjeta de débito'],['99','99 · Por definir']];
export function RecurringPreparationPanel({tenantId,agreementId,revision,locked,initialPeriodStart,onPendingChange}:{tenantId:string;agreementId:string;revision:number;locked:boolean;initialPeriodStart?:string;onPendingChange?:(pending:boolean)=>void}){
 const [data,setData]=useState<PreparationWorkspace|null>(null),[selected,setSelected]=useState(initialPeriodStart??''),[edit,setEdit]=useState<PreparedPeriod|null>(null);
 const [method,setMethod]=useState<PreparationPolicy['paymentMethod']>(null),[form,setForm]=useState<PreparationPolicy['paymentForm']>(null);
 const [enabled,setEnabled]=useState(false),[rate,setRate]=useState<'0'|'0.16'>('0.16'),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[uncertain,setUncertain]=useState(false);
 const [error,setError]=useState<string|null>(null),[notice,setNotice]=useState<string|null>(null),[preview,setPreview]=useState<string|null>(null);
 const endpoint=`/api/recurring-services/${encodeURIComponent(agreementId)}/preparation`,headers={'X-Tenant-Context':tenantId};
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview);},[preview]);
 useEffect(()=>{onPendingChange?.(dirty||busy||uncertain);return()=>onPendingChange?.(false);},[dirty,busy,uncertain,onPendingChange]);
 function accept(next:PreparationWorkspace){setData(next);setEnabled(next.policy?.enabled??false);setRate(next.policy?.vatRate??'0.16');setMethod(next.policy?.paymentMethod??null);setForm(next.policy?.paymentForm??null);setUncertain(false);
  const start=next.periods.some(p=>p.start===selected)?selected:next.periods.find(p=>p.draft&&!p.invoiceLinked)?.start??next.periods[0]?.start??'';
  setSelected(start);setEdit(next.periods.find(p=>p.start===start)?.draft??null);setDirty(false);setPreview(null);}
 async function load(){setBusy(true);setError(null);try{const response=await fetch(endpoint,{headers,cache:'no-store'}),result=await response.json();
  if(!response.ok){if([401,403,404].includes(response.status)){setData(null);setEdit(null);}throw Error(result.error??'No se pudo consultar la preparación');}accept(result);
 }catch(e){setError(e instanceof Error?e.message:'Consulta pendiente');}finally{setBusy(false);}}
 useEffect(()=>{setData(null);setEdit(null);setPreview(null);void load();},[tenantId,agreementId]); // eslint-disable-line react-hooks/exhaustive-deps
 async function act(action:PreparationAction){setBusy(true);setError(null);setNotice(null);setPreview(null);
  try{const response=await fetch(endpoint,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(action)}),result=await response.json();
   if(!response.ok){if(response.status>=500)setUncertain(true);if([401,403,404].includes(response.status)){setData(null);setEdit(null);}throw Error(result.error??'No se pudo guardar');}accept(result);
   setNotice(action.action==='save'?'Ajustes guardados sólo para este periodo. El previo requiere validación.':action.action==='save_and_approve'||action.action==='approve'?'Periodo validado. Continúa con «Generar prefactura».':action.action==='takeover'?'Tomaste control del periodo. La automatización conservará tus ajustes.':action.action==='reset'?'Borrador rehecho desde el acuerdo; revisa antes de validar.':'Configuración guardada. Los periodos que ya correspondan quedan preparados para revisión.');
  }catch(e){if(e instanceof TypeError||e instanceof SyntaxError)setUncertain(true);setError(e instanceof Error?e.message:'Consulta el resultado antes de repetir');}finally{setBusy(false);}}
 const period=data?.periods.find(p=>p.start===selected),editable=!!edit&&edit.mode==='manual'&&edit.status==='pending_review'&&!period?.invoiceLinked&&!period?.invoicePrepared;
 const blocked=busy||locked||uncertain,periodBlocked=blocked||!!period?.invoicePrepared;
 const missingFiscal=edit?.lines.filter(line=>!line.sku?.trim()||!line.claveProdServ||!line.claveUnidad)??[];
 const suggestion=period?.fiscalSuggestion;
 const canApplySuggestion=!!edit&&!!suggestion&&edit.lines.some(line=>{const saved=period?.draft?.lines.find(item=>item.lineId===line.lineId);
  return !!saved&&line.sku===saved.sku&&line.description===saved.description&&(!line.claveProdServ||!line.claveUnidad)&&suggestion.lines.some(item=>item.lineId===line.lineId);});
 function useFiscalSuggestion(){
  if(!edit||!period?.draft||!suggestion)return;
  const original=period.draft.lines;
  setEdit({...edit,lines:edit.lines.map(line=>{
   const saved=original.find(item=>item.lineId===line.lineId),suggested=suggestion.lines.find(item=>item.lineId===line.lineId);
   return saved&&suggested&&line.sku===saved.sku&&line.description===saved.description
    ?{...line,claveProdServ:line.claveProdServ||suggested.claveProdServ,claveUnidad:line.claveUnidad||suggested.claveUnidad,unidad:line.unidad||suggested.unidad}:line;
  })});
  setDirty(true);setPreview(null);setError(null);setNotice(`Revisa las claves de ${suggestion.sourceFolio}, las cantidades y los precios antes de validar.`);
 }
 function update(index:number,key:keyof PreparationLine,value:string|null){if(!edit)return;setEdit({...edit,lines:edit.lines.map((l,i)=>i===index?{...l,[key]:value}:l)});setDirty(true);setPreview(null);}
 async function openPreview(){setBusy(true);setError(null);try{
  const response=await fetch(`/api/recurring-services/${encodeURIComponent(agreementId)}/preview?${new URLSearchParams({start:selected})}`,{headers,cache:'no-store'});
  if(!response.ok){const result=await response.json();throw Error(result.error??'No se pudo abrir el previo');}
  if(!response.headers.get('content-type')?.startsWith('application/pdf'))throw Error('No se recibió un PDF');
  setPreview(URL.createObjectURL(await response.blob()));
 }catch(e){setError(e instanceof Error?e.message:'Previo pendiente');}finally{setBusy(false);}}
 let subtotal='';try{if(edit)subtotal=preparationSubtotal(edit.lines);}catch{subtotal='Completa cantidades y precios';}
 return <section aria-label="Preparación y control del periodo" className="space-y-4 rounded-xl border border-blue-300 bg-blue-50 p-4 text-zinc-950">
  <h2 className="text-xl font-semibold">Preparar y facturar el periodo</h2>
  <p>Revisa el borrador del mes, valida el previo y genera su prefactura. El timbrado requiere una confirmación adicional.</p>
  <button type="button" className={button} disabled={busy||(dirty&&!uncertain)} onClick={()=>void load()}>{uncertain?'Consultar resultado antes de repetir':'Actualizar preparación'}</button>
  {error?<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3">{error}</p>:null}
  {notice?<p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3">{notice}</p>:null}
  {data?<>
   {!data.periods.length?<p className="font-semibold">Primero registra un mes en «Meses a facturar». Aquí aparecerá su borrador para generar la prefactura. <a className="inline-flex min-h-11 items-center text-blue-900 underline" href="#meses-facturar">Elegir mes a facturar</a></p>:null}
   <details><summary className="min-h-11 cursor-pointer py-2 font-semibold">Preparación automática (opcional)</summary><fieldset disabled={blocked||dirty} className="space-y-2 rounded-lg border border-blue-200 bg-white p-3"><legend className="font-semibold">Configuración del acuerdo</legend>
    <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>Preparar automáticamente cuando corresponda cada periodo</label>
    <label className="block">IVA habitual<select className={input} aria-label="IVA habitual" value={rate} onChange={e=>setRate(e.target.value as '0'|'0.16')}><option value="0.16">IVA 16%</option><option value="0">IVA 0%</option></select></label>
    <div className="grid gap-3 md:grid-cols-2"><label>Método de pago habitual<select aria-label="Método de pago habitual" className={input} value={method??''} onChange={e=>setMethod(e.target.value as PreparationPolicy['paymentMethod']||null)}><option value="">Pendiente de definir</option><option value="PUE">PUE</option><option value="PPD">PPD</option></select></label>
    <label>Forma de pago habitual<select aria-label="Forma de pago habitual" className={input} value={form??''} onChange={e=>setForm(e.target.value as PreparationPolicy['paymentForm']||null)}><option value="">Pendiente de definir</option>{forms.map(([v,t])=><option key={v} value={v}>{t}</option>)}{form&&!forms.some(([v])=>v===form)?<option value={form}>{form}</option>:null}</select></label></div>
    <p className="text-sm">La preparación conserva los borradores existentes, tus ajustes y tus validaciones. El envío automático permanece deshabilitado.</p>
    {!data.schedulerEnabled?<p className="text-sm text-amber-950">La ejecución programada está pendiente de habilitación; al guardar se preparan los periodos que ya correspondan.</p>:null}
    <button type="button" className={button} onClick={()=>void act({action:'policy',expectedAgreementRevision:revision,expectedPolicyRevision:data.policyRevision,policy:{enabled,vatRate:rate,paymentMethod:method,paymentForm:form}})}>Guardar preparación automática</button>
   </fieldset></details>
   <label className="block font-semibold">Periodo a revisar<select className={input} aria-label="Periodo a revisar" value={selected} disabled={busy||dirty} onChange={e=>{setSelected(e.target.value);setEdit(data.periods.find(p=>p.start===e.target.value)?.draft??null);setPreview(null);}}>
    <option value="">Seleccionar periodo</option>{data.periods.map(p=><option key={p.start} value={p.start}>{day(p.start)} a {day(p.end)} · {p.invoiceLinked?'Factura vinculada':p.sourceChanged?'Origen cambió · revisar':p.draft?.status==='approved'?'Previo validado':p.draft?.mode==='manual'?'Control manual':p.draft?'Preparado · pendiente de revisión':'Sin preparar'}</option>)}
   </select></label>
   {period?<div className="space-y-3 rounded-lg border border-zinc-300 bg-white p-4">
    <p className="font-semibold">{period.invoiceLinked?'Periodo con factura vinculada':period.sourceChanged?'Cambió la información de origen':edit?.status==='approved'?'Previo validado · sin timbrar ni enviar':edit?.mode==='manual'?'Control manual · pendiente de revisión':edit?'Preparado automáticamente · pendiente de revisión':'Este periodo todavía no tiene un borrador'}</p>
    {edit?<p className="text-sm">Revisión {edit.revision} · Última actualización: {new Date(edit.updatedAt).toLocaleString('es-MX',{timeZone:'America/Mexico_City'})}</p>:null}
    {period.sourceChanged?<p className="text-amber-950">Las condiciones o datos fiscales de origen cambiaron. El sistema conserva tus ajustes; rehace el borrador desde el acuerdo para revisar la nueva base.</p>:null}
    {period.invoiceLinked?<p>La factura se conserva. Para cambiar un documento ya emitido usa el flujo de corrección fiscal.</p>:<div className="flex flex-wrap gap-2">
     {!edit?<p className="w-full">Siguiente paso: prepara el borrador de este mes con los conceptos del acuerdo. Después revisa los datos fiscales y valida el previo para generar la prefactura.</p>:null}
     <button type="button" className={`${button} ${!edit?'bg-blue-900 text-white':''}`} disabled={periodBlocked||dirty||editable} onClick={()=>void act({action:'takeover',start:selected,expectedRevision:edit?.revision??0})}>{!edit?'Preparar borrador de este mes':edit.status==='approved'?'Tomar control y volver a editar':'Tomar control'}</button>
     {edit?<button type="button" className={button} disabled={periodBlocked||dirty} onClick={()=>void act({action:'reset',start:selected,expectedRevision:edit.revision})}>Rehacer desde el acuerdo</button>:null}
    </div>}
    {edit?<>
     <p className="text-sm">Los ajustes de abajo corresponden sólo a este periodo. Cambiar condiciones permanentes requiere guardar una revisión futura del acuerdo. «Rehacer desde el acuerdo» reemplaza los ajustes del mes.</p>
     {missingFiscal.length?<div className="rounded-lg border border-amber-400 bg-amber-50 p-3"><p className="font-semibold">Faltan las claves fiscales de {missingFiscal.length===1?'una partida':`${missingFiscal.length} partidas`}.</p><p className="text-sm">Completa la clave de producto y la unidad SAT para continuar con la prefactura.</p>
      {editable&&suggestion&&canApplySuggestion?<><p className="mt-2 text-sm">Encontramos estos datos en la factura anterior {suggestion.sourceFolio}. Se copiarán sólo a los campos vacíos para que los revises:</p><ul className="mt-1 text-sm">{suggestion.lines.map(line=><li key={line.lineId}>{edit.lines.find(item=>item.lineId===line.lineId)?.description}: {line.claveProdServ} · {line.claveUnidad}</li>)}</ul><button type="button" className={`${button} mt-2 bg-blue-900 text-white`} disabled={blocked} onClick={useFiscalSuggestion}>Usar estas claves para revisión</button></>:null}
     </div>:null}
     <fieldset disabled={periodBlocked||!editable} className="space-y-3">
      {edit.lines.map((line,index)=><div key={line.lineId} className="space-y-2 rounded-lg border border-zinc-300 p-3">
       <div className="grid gap-3 md:grid-cols-2"><label>Número de parte<input className={input} aria-label={`Número de parte ${index+1}`} value={line.sku??''} onChange={e=>update(index,'sku',e.target.value||null)}/></label>
       <label>Descripción<input className={input} aria-label={`Descripción del periodo ${index+1}`} value={line.description} onChange={e=>update(index,'description',e.target.value)}/></label>
       <label>Cantidad<input className={input} inputMode="decimal" aria-label={`Cantidad del periodo ${index+1}`} value={line.quantity} onChange={e=>update(index,'quantity',e.target.value)}/></label>
       <label>Precio unitario<input className={input} inputMode="decimal" aria-label={`Precio del periodo ${index+1}`} value={line.unitPrice} onChange={e=>update(index,'unitPrice',e.target.value)}/></label></div>
       <details open={!line.claveProdServ||!line.claveUnidad||undefined}><summary className="min-h-11 cursor-pointer py-2">Datos fiscales de la partida</summary><div className="grid gap-3 md:grid-cols-2">
        <label>Clave ProdServ<input className={input} value={line.claveProdServ??''} onChange={e=>update(index,'claveProdServ',e.target.value||null)}/></label>
        <label>ClaveUnidad<input className={input} value={line.claveUnidad??''} onChange={e=>update(index,'claveUnidad',e.target.value||null)}/></label>
        <label>Unidad<input className={input} value={line.unidad??''} onChange={e=>update(index,'unidad',e.target.value||null)}/></label>
        <label>Objeto de impuesto<input className={input} value={line.objetoImp} readOnly/></label>
       </div></details>
       <button type="button" className={button} disabled={edit.lines.length<=1} onClick={()=>{setEdit({...edit,lines:edit.lines.filter((_,i)=>i!==index)});setDirty(true);setPreview(null);}}>Quitar partida {index+1} del periodo</button>
      </div>)}
      <button type="button" className={button} disabled={edit.lines.length>=50} onClick={()=>{setEdit({...edit,lines:[...edit.lines,{lineId:crypto.randomUUID(),sku:null,description:'',quantity:'1',unitPrice:'0',claveProdServ:null,claveUnidad:null,unidad:null,objetoImp:'02'}]});setDirty(true);setPreview(null);}}>Agregar partida al periodo</button>
      <label className="block">IVA de este periodo<select className={input} value={edit.vatRate} onChange={e=>{setEdit({...edit,vatRate:e.target.value as '0'|'0.16'});setDirty(true);setPreview(null);}}><option value="0.16">IVA 16%</option><option value="0">IVA 0%</option></select></label>
      <div className="grid gap-3 md:grid-cols-2"><label>Método de este periodo<select aria-label="Método de este periodo" className={input} value={edit.paymentMethod??''} onChange={e=>{setEdit({...edit,paymentMethod:e.target.value as PreparedPeriod['paymentMethod']||null});setDirty(true);setPreview(null);}}><option value="">Pendiente de definir</option><option value="PUE">PUE</option><option value="PPD">PPD</option></select></label>
      <label>Forma de este periodo<select aria-label="Forma de este periodo" className={input} value={edit.paymentForm??''} onChange={e=>{setEdit({...edit,paymentForm:e.target.value as PreparedPeriod['paymentForm']||null});setDirty(true);setPreview(null);}}><option value="">Pendiente de definir</option>{forms.map(([v,t])=><option key={v} value={v}>{t}</option>)}{edit.paymentForm&&!forms.some(([v])=>v===edit.paymentForm)?<option value={edit.paymentForm}>{edit.paymentForm}</option>:null}</select></label></div>
      <label className="block">Observación en la factura<textarea className={input} rows={2} maxLength={1000} value={edit.notes} onChange={e=>{setEdit({...edit,notes:e.target.value});setDirty(true);setPreview(null);}}/></label>
      <button type="button" className={`${button} bg-zinc-900 text-white`} disabled={!dirty} onClick={()=>void act({action:'save',start:selected,expectedRevision:edit.revision,vatRate:edit.vatRate,lines:edit.lines,notes:edit.notes,paymentMethod:edit.paymentMethod,paymentForm:edit.paymentForm})}>Guardar ajustes de este periodo</button>
     </fieldset>
     <p>Subtotal antes de impuestos: <strong>{subtotal} {period.currency}</strong> · IVA {edit.vatRate==='0.16'?'16%':'0%'}</p>
     {dirty?<p className="font-semibold text-amber-950">Revisa los cambios y guárdalos para continuar.</p>:null}
     <div className="flex flex-wrap items-center gap-3"><button type="button" className={button} disabled={busy||dirty||uncertain} onClick={()=>void openPreview()}>Ver previo del periodo</button>
      {preview?<a className="font-semibold text-blue-900 underline" href={preview} target="_blank" rel="noreferrer">Abrir previo guardado</a>:null}
      {dirty&&editable&&!period.sourceChanged?<button type="button" className={`${button} bg-blue-900 text-white`} disabled={blocked} onClick={()=>void act({action:'save_and_approve',start:selected,expectedRevision:edit.revision,vatRate:edit.vatRate,lines:edit.lines,notes:edit.notes,paymentMethod:edit.paymentMethod,paymentForm:edit.paymentForm})}>Guardar y validar este periodo</button>:null}
      {!period.invoiceLinked?<button type="button" className={button} disabled={blocked||dirty||period.sourceChanged||edit.status==='approved'} onClick={()=>void act({action:'approve',start:selected,expectedRevision:edit.revision})}>Validar este previo</button>:null}
     </div><p className="text-sm">Validar conserva tu revisión del borrador. No timbra ni envía la factura.</p>
     <RecurringInvoicePanel key={selected} tenantId={tenantId} agreementId={agreementId} start={selected} preparationRevision={edit.revision}
      approved={edit.status==='approved'&&!period.sourceChanged&&!dirty} currency={period.currency} locked={busy||locked||dirty||uncertain} onChange={()=>void load()}/>
    </>:null}
   </div>:null}
  </>:null}
 </section>;
}
