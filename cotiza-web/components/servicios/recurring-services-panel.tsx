"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { assertActivatable, assertSubscriptionPilot, boundary, defaultRecurringDocumentPolicy, hasRecurringDocuments, isBoundary, missingTerms, PRICE_CHANGE_COMMERCIAL_NOTE, recurringCalendarStart, recurringOriginLabels, recurringTermsSchema, subscriptionMode, todayInZone, validDate, type RecurringAction, type RecurringBillingContact, type RecurringDocumentPolicy, type RecurringTerms, type RecurringView, type RecurringWorkspace } from "@/lib/domain/recurring-services";
import { RecurringRenewalNotice } from "./recurring-renewal-notice";
import { RecurringBillingPanel } from "./recurring-billing-panel";
import { RecurringClientPicker } from "./recurring-client-picker";

const button="min-h-11 rounded-lg border border-zinc-400 px-4 py-2 text-sm font-semibold disabled:opacity-50";
const input="mt-1 min-h-11 w-full rounded-lg border border-zinc-400 bg-white px-3 py-2 text-zinc-950 disabled:bg-zinc-100";
const status={draft:"Borrador",active:"Activo",paused:"Pausado",ended:"Terminado"};
const contractLabels={month_to_month:"Mes a mes, sin plazo mínimo",fixed_term:"Plazo fijo"};
const cadenceLabels={monthly:"Facturación mensual",annual:"Facturación anual",quarterly:"Facturación trimestral"};
function emptyTerms():RecurringTerms {return {title:"",clientId:null,contractKind:null,startsOn:null,endsOn:null,autoRenew:null,noticeDays:null,cadence:null,basis:null,anchorDay:null,timezone:"America/Mexico_City",dueDays:null,currency:null,effectiveFrom:null,acceptanceEvidence:"",lines:[]};}
function day(value:string) {const [y,m,d]=value.split('-');return `${d}/${m}/${y}`;}
function month(value:string) {return new Intl.DateTimeFormat('es-MX',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${value}T00:00:00Z`));}
const termInputs:Record<string,string>={'Cliente':'Buscar cuenta','Modalidad contractual':'Plazo contractual','Inicio':'Inicio del contrato','Inicio de seguimiento':'Inicio del seguimiento en Cotiza','Fecha del antecedente histórico':'Servicio iniciado antes de','Evidencia del antecedente histórico':'Evidencia del antecedente histórico','Fin del contrato fijo':'Último día del contrato','Renovación pactada':'Renovación pactada','Periodicidad':'Frecuencia de facturación','Adelantado o vencido':'Cuándo se factura el periodo','Día ancla':'Día en que inicia cada periodo','Días de pago':'Plazo de pago en días','Moneda':'Moneda','Aceptación / contrato':'Referencia de aceptación o contratación','Fecha efectiva':'Condiciones vigentes desde','Partidas y precios':'Descripción','Administrador destinatario':'Administrador destinatario','Referencia estable del servicio':'Referencia estable del servicio','Referencia de la venta aceptada':'Referencia de la venta original'};
const pendingLabels:Record<string,string>={'Cliente':'Selecciona la cuenta','Modalidad contractual':'Indica si el acuerdo es mes a mes o por plazo fijo','Inicio':'Indica cuándo comenzó el servicio o registra su antecedente','Inicio de seguimiento':'Indica desde cuándo lo llevarás en Cotiza','Fecha del antecedente histórico':'Indica antes de qué fecha inició el servicio','Evidencia del antecedente histórico':'Explica cómo sabes cuándo inició','Fin del contrato fijo':'Indica el último día del contrato','Renovación pactada':'Indica si hay renovación automática pactada','Periodicidad':'Indica cada cuándo se factura','Adelantado o vencido':'Indica si se factura al inicio o al terminar el periodo','Día ancla':'Indica el día en que inicia cada periodo','Días de pago':'Indica cuántos días hay para pagar (0 si no hay crédito)','Moneda':'Elige la moneda','Aceptación / contrato':'Agrega la referencia de contratación','Fecha efectiva':'Indica desde cuándo aplican las condiciones','Partidas y precios':'Agrega las partidas, cantidades y precios','Administrador destinatario':'Selecciona al destinatario de la factura','Referencia estable del servicio':'Agrega una referencia para identificar el servicio','Referencia de la venta aceptada':'Agrega la referencia de la venta aceptada'};
function shiftDay(value:string,days:number) {
  if(!validDate(value))return value;
  const date=new Date(`${value}T00:00:00Z`);date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}
type IssueLink={label:string;target:string};
type FormIssue={message:string;links:IssueLink[]};
function draftIssues(t:RecurringTerms):FormIssue[] {
  const issues:FormIssue[]=[], parsed=recurringTermsSchema.safeParse(t);
  if(!parsed.success)for(const issue of parsed.error.issues) {
    const message=issue.message, path=issue.path;
    if(message==='El inicio exacto contradice el antecedente anterior a la fecha indicada') {
      issues.push({message:`El inicio del contrato es el ${day(t.startsOn!)}, pero registraste que el servicio comenzó antes del ${day(t.serviceHistory!.startedBefore!)}. Revisa cuál fecha es correcta. Si no conoces el día exacto, deja vacío el inicio del contrato.`,links:[{label:'Revisar inicio del contrato',target:'Inicio del contrato'},{label:'Revisar «servicio iniciado antes de»',target:'Servicio iniciado antes de'}]});
    } else if(message==='El fin exclusivo debe ser posterior al inicio') {
      issues.push({message:'El último día del contrato no puede ser anterior al inicio. Revisa ambas fechas.',links:[{label:'Revisar último día del contrato',target:'Último día del contrato'},{label:'Revisar inicio del contrato',target:'Inicio del contrato'}]});
    } else if(message==='El seguimiento no puede comenzar antes del servicio') {
      issues.push({message:'El seguimiento en Cotiza comienza antes de la fecha de inicio del contrato. Revisa ambas fechas.',links:[{label:'Revisar inicio del seguimiento',target:'Inicio del seguimiento en Cotiza'},{label:'Revisar inicio del contrato',target:'Inicio del contrato'}]});
    } else if(message==='El seguimiento debe comenzar dentro de la vigencia') {
      issues.push({message:'El seguimiento en Cotiza comienza después de que termina el contrato. Revisa ambas fechas.',links:[{label:'Revisar inicio del seguimiento',target:'Inicio del seguimiento en Cotiza'},{label:'Revisar último día del contrato',target:'Último día del contrato'}]});
    } else {
      const key=String(path[0]??'');
      const labels:Record<string,[string,string]>={title:['Revisa el nombre del servicio.','Nombre del servicio'],startsOn:['Revisa la fecha de inicio del contrato.','Inicio del contrato'],endsOn:['Revisa el último día del contrato.','Último día del contrato'],trackingStartsOn:['Revisa la fecha de inicio del seguimiento.','Inicio del seguimiento en Cotiza'],effectiveFrom:['Revisa la fecha desde la que aplican las condiciones.','Condiciones vigentes desde'],timezone:['Revisa la zona horaria.','Zona horaria'],anchorDay:['Indica un día de inicio entre 1 y 31.','Día en que inicia cada periodo'],dueDays:['Indica un plazo de pago entre 0 y 365 días.','Plazo de pago en días'],lines:['Revisa la descripción, cantidad y precio de cada partida.','Descripción']};
      const [description,target]=labels[key]??[message,'Nombre del servicio'];
      if(!issues.some(item=>item.message===description))issues.push({message:description,links:[{label:'Ir al dato',target}]});
    }
  }
  const start=recurringCalendarStart(t);
  if(start&&validDate(start)&&t.effectiveFrom&&validDate(t.effectiveFrom)&&t.effectiveFrom>start)
    issues.push({message:'Las condiciones empiezan después del primer periodo. Indica una fecha igual o anterior al inicio del seguimiento.',links:[{label:'Revisar fecha de las condiciones',target:'Condiciones vigentes desde'}]});
  if(!t.startsOn&&start&&t.serviceHistory?.startedBefore&&t.serviceHistory.startedBefore>start)
    issues.push({message:'El antecedente no confirma que el servicio ya existía al iniciar el seguimiento. Revisa ambas fechas.',links:[{label:'Revisar antecedente del servicio',target:'Servicio iniciado antes de'},{label:'Revisar inicio del seguimiento',target:'Inicio del seguimiento en Cotiza'}]});
  if(start&&validDate(start)&&t.anchorDay&&Number.isInteger(t.anchorDay)&&t.anchorDay>=1&&t.anchorDay<=31) {
    const last=new Date(Date.UTC(Number(start.slice(0,4)),Number(start.slice(5,7)),0)).getUTCDate();
    if(Number(start.slice(8,10))!==Math.min(t.anchorDay,last))issues.push({message:`El primer periodo comienza el ${day(start)}, pero elegiste el día ${t.anchorDay} para iniciar cada periodo. Ajusta una de las dos fechas.`,links:[{label:'Revisar inicio del periodo',target:t.trackingStartsOn?'Inicio del seguimiento en Cotiza':'Inicio del contrato'},{label:'Revisar día de inicio',target:'Día en que inicia cada periodo'}]});
    if(t.endsOn&&validDate(t.endsOn)&&t.endsOn>start&&t.cadence&&!isBoundary(t,t.endsOn))
      issues.push({message:'El último día del contrato debe completar un periodo de facturación. Por ejemplo, si cada periodo comienza el día 1, termina el último día del mes. Si el acuerdo sigue mes a mes sin fecha de término, deja ese campo vacío.',links:[{label:'Revisar último día del contrato',target:'Último día del contrato'}]});
  }
  try{assertSubscriptionPilot(t);}catch(failure){
    const message=failure instanceof Error?failure.message:'';
    if(message.includes('doce meses'))issues.push({message:'Para facturación anual, el contrato debe cubrir doce meses completos. Revisa el último día del contrato.',links:[{label:'Revisar último día del contrato',target:'Último día del contrato'}]});
    else if(message.includes('piloto'))issues.push({message:'Revisa el plazo y la frecuencia: están disponibles mes a mes con facturación mensual, o plazo fijo de doce meses con facturación anual.',links:[{label:'Revisar plazo contractual',target:'Plazo contractual'},{label:'Revisar frecuencia',target:'Frecuencia de facturación'}]});
    else if(message.includes('incorporación'))issues.push({message:'El seguimiento de un servicio existente está disponible para acuerdos mes a mes con facturación mensual.',links:[{label:'Revisar plazo contractual',target:'Plazo contractual'},{label:'Revisar frecuencia',target:'Frecuencia de facturación'}]});
    else issues.push({message:message||'Revisa las condiciones del acuerdo.',links:[{label:'Revisar datos',target:'Nombre del servicio'}]});
  }
  if(parsed.success&&!missingTerms(t).length&&!issues.length)try{assertActivatable(t);}catch(failure){issues.push({message:failure instanceof Error?failure.message:'Revisa las condiciones del acuerdo.',links:[{label:'Revisar datos',target:'Inicio del contrato'}]});}
  return issues;
}
function nextPeriodStart(agreement?:RecurringView) {
  if(!agreement)return '';
  try{return agreement.status==='paused'&&subscriptionMode(agreement.terms)==='annual'?todayInZone(agreement.terms.timezone):agreement.periods.length?agreement.periods.at(-1)!.end:boundary(agreement.terms,0);}catch{return '';}
}
function agreementLocation(id?:string,billing=false) {
  const url=new URL(window.location.href);
  if(id){url.searchParams.set('agreementId',id);url.hash=billing?'facturacion-periodos':'detalle-acuerdo';}
  else{url.searchParams.delete('agreementId');url.hash='';}
  window.history.replaceState(window.history.state,'',url);
}
export function RecurringServicesPanel({tenantId,initialWorkspace,initialAgreement}:{tenantId:string;initialWorkspace?:RecurringWorkspace;initialAgreement?:RecurringView}) {
  const [workspace,setWorkspace]=useState<RecurringWorkspace|null>(initialWorkspace??null),[selected,setSelected]=useState<RecurringView|null>(initialAgreement??null);
  const [terms,setTerms]=useState<RecurringTerms>(()=>initialAgreement?.terms??emptyTerms()),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
  const [uncertain,setUncertain]=useState(false),[notice,setNotice]=useState<string|null>(null);
  const [evidence,setEvidence]=useState(''),[from,setFrom]=useState(()=>nextPeriodStart(initialAgreement)),[count,setCount]=useState(1);
  const [periodStart,setPeriodStart]=useState<string|null>(null),[periodPending,setPeriodPending]=useState(false);
  const [billingContacts,setBillingContacts]=useState<{clientId:string;items:RecurringBillingContact[];error:string|null}|null>(null);
  const [detailOpen,setDetailOpen]=useState(initialAgreement?1:0);
  const requestId=useRef<string|null>(null),controller=useRef<AbortController|null>(null);
  const editorHeading=useRef<HTMLHeadingElement>(null);
  const billingSection=useRef<HTMLDivElement>(null);
  const editorForm=useRef<HTMLFormElement>(null),calendarSection=useRef<HTMLElement>(null),decisionSection=useRef<HTMLFieldSetElement>(null);
  function focusSection(target:HTMLElement|null) {target?.focus({preventScroll:true});target?.scrollIntoView?.({block:'start',behavior:'instant'});}
  function focusTerm(name:string) {
    const label=[...editorForm.current?.querySelectorAll('label')??[]].find(item=>item.firstChild?.textContent===name);
    const control=label?.querySelector<HTMLElement>('input,select,textarea')??(label?.htmlFor?document.getElementById(label.htmlFor):null)??(name==='Descripción'?[...editorForm.current?.querySelectorAll('button')??[]].find(button=>button.textContent==='Agregar partida'):null);
    focusSection(control??editorForm.current);
  }
  function openPeriod(start:string) {if(periodPending||dirty||locked)return;setPeriodStart(start);focusSection(billingSection.current);}
  useEffect(()=>{
    if(!detailOpen)return;
    const target=window.location.hash==='#facturacion-periodos'?billingSection.current:window.location.hash==='#meses-facturar'?calendarSection.current:editorHeading.current;
    target?.focus({preventScroll:true});
    target?.scrollIntoView?.({block:'start',behavior:'instant'});
  },[detailOpen]);
  const headers={'X-Tenant-Context':tenantId};
  const load=useCallback(async(search='',before?:string)=>{
    controller.current?.abort();const abort=new AbortController();controller.current=abort;
    setBusy(true);setError(null);
    try {
      const params=new URLSearchParams({clientSearch:search,...(before?{before}:{})});
      const response=await fetch(`/api/recurring-services?${params}`,{headers:{'X-Tenant-Context':tenantId},cache:'no-store',signal:abort.signal});
      const payload=await response.json();if(!response.ok)throw Error(payload.error??'No se pudo consultar');
      if(!abort.signal.aborted)setWorkspace(previous=>({...payload,agreements:before?[...(previous?.agreements??[]),...payload.agreements]:payload.agreements}));
    }catch(failure){if(!abort.signal.aborted){setWorkspace(null);setSelected(null);setTerms(emptyTerms());setError(failure instanceof Error?failure.message:'No se pudo consultar');}}
    finally{if(!abort.signal.aborted)setBusy(false);}
  },[tenantId]);
  useEffect(()=>{let disposed=false;queueMicrotask(()=>{if(!disposed&&!initialWorkspace)void load();});return()=>{disposed=true;controller.current?.abort();};},[load,initialWorkspace]);
  const documents=terms.documents??defaultRecurringDocumentPolicy();
  const needsContact=hasRecurringDocuments(documents)&&documents.delivery==='assigned_contact';
  useEffect(()=>{
    const clientId=terms.clientId;
    if(!clientId||!needsContact)return;
    const abort=new AbortController();
    async function readContacts() {
      try {
        const response=await fetch(`/api/recurring-services?${new URLSearchParams({contactsFor:clientId!})}`,{headers:{'X-Tenant-Context':tenantId},cache:'no-store',signal:abort.signal});
        const data=await response.json();
        if(!response.ok)throw Error(data.error??'No se pudieron consultar los contactos');
        if(!abort.signal.aborted)setBillingContacts({clientId:clientId!,items:data.contacts,error:null});
      }catch(failure){if(!abort.signal.aborted)setBillingContacts({clientId:clientId!,items:[],error:failure instanceof Error?failure.message:'No se pudieron consultar los contactos'});}
    }
    void readContacts();return()=>abort.abort();
  },[tenantId,terms.clientId,needsContact]);
  function select(agreement:RecurringView,billing=false) {
    setDetailOpen(value=>value+1);agreementLocation(agreement.id,billing&&agreement.status!=='draft');
    setSelected(agreement);setTerms(agreement.terms);setError(null);setNotice(null);setEvidence('');setUncertain(false);
    requestId.current=null;setCount(1);setPeriodStart(null);
    setFrom(nextPeriodStart(agreement));
  }
  async function act(action:RecurringAction) {
    setBusy(true);setError(null);setNotice(null);
    try {
      const response=await fetch('/api/recurring-services',{method:'POST',credentials:'same-origin',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(action)});
      const result=await response.json();
      if(!response.ok) {if(response.status>=500)setUncertain(true);if([401,403,404].includes(response.status)){setWorkspace(null);setSelected(null);setTerms(emptyTerms());}throw Error(result.error??'No se pudo confirmar');}
      const agreement=result.agreement as RecurringView;
      select(agreement,action.action==='generate');setWorkspace(old=>old?{...old,agreements:[agreement,...old.agreements.filter(a=>a.id!==agreement.id)]}:old);
      if(action.action==='generate')setPeriodStart(action.from);
      if(action.action==='activate'){const url=new URL(window.location.href);url.hash='meses-facturar';window.history.replaceState(window.history.state,'',url);}
      setNotice(action.action==='generate'?'Periodo registrado. Continúa abajo con «Preparar borrador de este mes» o revisa el borrador existente.':action.action==='activate'?'Acuerdo activo. Elige el mes que vas a facturar.':'Acuerdo guardado.');
    }catch(failure){setError(failure instanceof Error?failure.message:'No se pudo confirmar');if(action.action==='activate')focusSection(decisionSection.current);if(!(failure instanceof Error)||failure instanceof TypeError||failure instanceof SyntaxError)setUncertain(true);}
    finally{setBusy(false);}
  }
  async function recover() {
    setBusy(true);setError(null);
    try {
      const url=selected?`/api/recurring-services/${selected.id}`:`/api/recurring-services?requestId=${requestId.current??''}`;
      const response=await fetch(url,{headers,cache:'no-store'}),data=await response.json();
      if(!response.ok){if([401,403,404].includes(response.status)){setWorkspace(null);setSelected(null);setTerms(emptyTerms());}throw Error(data.error??'No se pudo consultar el resultado');}
      if(data.agreement){select(data.agreement);setWorkspace(old=>old?{...old,agreements:[data.agreement,...old.agreements.filter(a=>a.id!==data.agreement.id)]}:old);}
      else {setUncertain(false);setNotice('Alta aún no localizada. Puedes reintentar con la misma clave y contenido.');}
    }catch(failure){setError(failure instanceof Error?failure.message:'Consulta pendiente');}
    finally{setBusy(false);}
  }
  function field<K extends keyof RecurringTerms>(key:K,value:RecurringTerms[K]) {setError(null);setNotice(null);setTerms(t=>({...t,[key]:value}));}
  function documentField<K extends keyof RecurringDocumentPolicy>(key:K,value:RecurringDocumentPolicy[K]) {
    setTerms(t=>({...t,documents:{...defaultRecurringDocumentPolicy(),...t.documents,[key]:value}}));
  }
  function changeClient(clientId: string | null) {
    if(clientId===terms.clientId)return;
    setBillingContacts(null);setError(null);setNotice(null);
    setTerms(t=>{
      const next={...t,clientId,...(t.documents?{documents:{...t.documents,recipientContactId:null}}:{})};
      if(t.clientId&&t.clientId!==clientId){
        delete next.trackingStartsOn;delete next.serviceHistory;
        if(next.commercialOrigin)next.commercialOrigin={...next.commercialOrigin,serviceReference:'',originalSaleReference:''};
      }
      return next;
    });
  }
  function save() {
    if(!recurringTermsSchema.safeParse(terms).success){
      const first=issues[0];setError(first?.message??'Revisa los datos antes de guardar.');
      if(selected?.status==='draft')focusSection(activationGuide.current);else focusTerm(first?.links[0].target??'Nombre del servicio');
      return;
    }
    if(selected)void act({action:'revise',id:selected.id,expectedRevision:selected.revision,terms});
    else {requestId.current??=crypto.randomUUID();void act({action:'create',requestId:requestId.current,terms});}
  }
  function activate() {
    if(!selected||selected.status!=='draft'||locked||periodPending)return;
    if(issues.length||pending.length){focusSection(activationGuide.current);return;}
    void act({action:'activate',id:selected.id,expectedRevision:selected.revision,...(dirty?{terms}:{})});
  }
  function newAgreement(existing = false) {
    setDetailOpen(value=>value+1);agreementLocation();
    setSelected(null);setTerms({...emptyTerms(),...(existing?{commercialOrigin:{kind:'existing_service' as const,serviceReference:'',originalSaleReference:''}}:{})});
    setCount(1);setPeriodStart(null);
    setError(null);setNotice(null);setEvidence('');setFrom('');setBillingContacts(null);requestId.current=null;
  }
  const locked=busy||uncertain||selected?.status==='ended';
  const dirty=selected!==null && JSON.stringify(terms)!==JSON.stringify(selected.terms);
  const annualResume=selected?.status==='paused'&&subscriptionMode(selected.terms)==='annual';
  const pending=missingTerms(terms);
  const issues=draftIssues(terms);
  const activationGuide=useRef<HTMLElement>(null);
  const needsAttention=!!(issues.length||pending.length);
  function pendingTarget(name:string) {return name==='Inicio de seguimiento'&&terms.commercialOrigin?.kind!=='existing_service'?'Inicio del contrato':termInputs[name]??'Nombre del servicio';}
  return <div className="space-y-6 text-zinc-950">
    <header><h1 className="text-2xl font-bold">Suscripciones</h1><p className="mt-2 text-zinc-700">Mensual renovable y anual con pago único. Acuerdos y periodos por cliente · SynAppsSys.</p>
      <p className="mt-2 rounded-lg border border-indigo-300 bg-indigo-50 p-3 text-sm">Un acuerdo reúne el servicio y sus mensualidades. Cada mes se registra como periodo del mismo acuerdo. Las oportunidades corresponden a ventas adicionales o renovaciones que requieren negociación.</p>
      <p className="mt-2 text-sm text-zinc-700">La emisión de facturas, los pagos y los envíos se revisan por separado. Los importes del calendario no se suman como oportunidades nuevas.</p></header>
    {error&&selected?.status!=='draft'?<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3">{error}</p>:null}
    {notice?<p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3">{notice}</p>:null}
    {uncertain?<button disabled={busy} className={button} onClick={()=>void recover()}>Consultar resultado antes de continuar</button>:null}
    <section aria-label="Cartera" className="rounded-xl border border-zinc-300 bg-white p-4">
      <div className="flex flex-wrap justify-between gap-3"><h2 className="text-xl font-semibold">Acuerdos registrados</h2><div className="flex flex-wrap gap-3"><button className={button} disabled={busy||uncertain||periodPending} onClick={()=>newAgreement(true)}>Incorporar servicio existente</button><button className={button} disabled={busy||uncertain||periodPending} onClick={()=>newAgreement()}>Nuevo acuerdo</button></div></div>
      <p className="mt-2 text-sm text-zinc-700">Avisos sobre la vigencia del contrato y su preaviso. Revisa por separado la cobertura de licencias, la facturación y los pagos.</p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">{workspace?.agreements.map(a=><li key={a.id} className="min-w-0 rounded-lg border border-zinc-300 p-3"><p className="font-semibold break-words">{a.number} · {a.terms.title}</p>{a.terms.commercialOrigin?<p className="mt-1 break-words text-sm font-semibold text-indigo-950">{recurringOriginLabels[a.terms.commercialOrigin.kind]} · {a.terms.commercialOrigin.serviceReference||'Referencia pendiente'}</p>:null}<p className="text-sm">{status[a.status]} · {a.terms.contractKind?contractLabels[a.terms.contractKind]:'Plazo contractual pendiente'} · {a.terms.cadence?cadenceLabels[a.terms.cadence]:'Frecuencia pendiente'} · {a.terms.currency??'Moneda pendiente'} · {a.missing.length} datos por completar en lo guardado</p><RecurringRenewalNotice review={a.renewalReview}/><button className={`${button} mt-2`} disabled={busy||uncertain||periodPending} onClick={()=>select(a)}>Abrir acuerdo</button><button className={`${button} ml-2 mt-2 bg-blue-900 text-white`} disabled={busy||uncertain||periodPending} onClick={()=>select(a,true)}>Facturar periodos</button></li>)}</ul>
      {workspace?.agreements.length===0?<p className="mt-3">Aún no hay acuerdos. Puedes comenzar con un borrador y completar sus condiciones.</p>:null}
      {workspace?.hasMore?<button className={`${button} mt-3`} disabled={busy} onClick={()=>void load('',workspace.agreements.at(-1)?.number)}>Ver más acuerdos</button>:null}
    </section>
    <section aria-label="Detalle del acuerdo" className="rounded-xl border border-zinc-300 bg-white p-4">
      <h2 id="detalle-acuerdo" ref={editorHeading} tabIndex={-1} className="scroll-mt-4 rounded text-xl font-semibold focus:outline-2 focus:outline-offset-4 focus:outline-indigo-600">{selected?`${selected.number} · ${status[selected.status]} · ${selected.terms.title}`:'Alta de acuerdo'}</h2>
      {selected?<Link className="mt-2 inline-flex min-h-11 items-center text-sm text-blue-800 underline" href={`/servicios-recurrentes?agreementId=${encodeURIComponent(selected.id)}#detalle-acuerdo`}>Enlace de este acuerdo</Link>:null}
      {selected?<><RecurringRenewalNotice review={selected.renewalReview}/>{selected.terms.clientId?<Link className="mt-2 inline-flex min-h-11 items-center text-sm text-blue-800 underline" href={`/clientes/${encodeURIComponent(selected.terms.clientId)}`}>Ver ficha del cliente</Link>:null}</>:null}
      <p className="mt-1 text-sm text-zinc-700">Guardar conserva una revisión. Activar requiere condiciones completas y aceptación documentada.</p>
      {selected?<section ref={activationGuide} tabIndex={-1} aria-label="Siguiente paso para facturar" className="mt-4 space-y-3 rounded-xl border-2 border-blue-400 bg-blue-50 p-4">
        <h3 className="text-lg font-semibold">Qué sigue para facturar</h3>
        <p className="text-sm text-zinc-700">1. Completar y activar el acuerdo · 2. Elegir el mes · 3. Revisar y generar prefactura · 4. Confirmar la factura y su envío.</p>
        {selected.status==='draft'&&issues.length?<><p className="font-semibold">Revisa estos datos antes de activar:</p><ul className="space-y-3">{issues.map((issue,index)=><li key={`${issue.message}-${index}`} className="rounded-lg border border-amber-300 bg-white p-3"><p>{issue.message}</p><div className="flex flex-wrap gap-x-4">{issue.links.map(link=><button type="button" key={link.label} className="min-h-11 text-left font-semibold text-blue-900 underline" disabled={locked} onClick={()=>focusTerm(link.target)}>{link.label}</button>)}</div></li>)}</ul></>:null}
        {selected.status==='draft'&&pending.length?<><p className="font-semibold">Completa estos {pending.length} datos para activar:</p><ul className="space-y-1">{pending.map(name=><li key={name}><button type="button" className="min-h-11 text-left font-semibold text-blue-900 underline" disabled={locked} onClick={()=>focusTerm(pendingTarget(name))}>{pendingLabels[name]??name}</button></li>)}</ul></>:null}
        {selected.status==='ended'?<p>El acuerdo terminó. Puedes consultar las facturas de sus meses registrados.</p>:dirty&&selected.status!=='draft'?<><p>Hay cambios pendientes de guardar.</p><button type="button" className={`${button} bg-blue-900 text-white`} disabled={locked||periodPending} onClick={()=>editorForm.current?.requestSubmit()}>Guardar cambios del acuerdo</button></>:selected.status==='draft'?<button type="button" className={`${button} bg-blue-900 text-white`} disabled={locked} onClick={()=>issues.length?focusTerm(issues[0].links[0].target):pending.length?focusTerm(pendingTarget(pending[0])):focusSection(decisionSection.current)}>{needsAttention?'Ir al primer dato pendiente':'Revisar y activar acuerdo'}</button>:selected.status==='paused'?<button type="button" className={button} disabled={locked||periodPending} onClick={()=>focusSection(decisionSection.current)}>Revisar reanudación del acuerdo</button>:<><p>{selected.periods.length?'Elige un mes registrado para continuar con su borrador o factura.':'Registra el primer mes de servicio para habilitar su borrador y prefactura.'}</p><button type="button" className={`${button} bg-blue-900 text-white`} disabled={locked||periodPending} onClick={()=>focusSection(calendarSection.current)}>Elegir mes a facturar</button></>}
      </section>:null}
      <form ref={editorForm} tabIndex={-1} onChangeCapture={()=>{setError(null);setNotice(null);}} onSubmit={e=>{e.preventDefault();save();}} className="mt-4 space-y-4">
        <fieldset disabled={locked||periodPending||!!selected&&selected.status!=='draft'} className="grid gap-4 rounded-lg border border-indigo-300 bg-indigo-50 p-4 sm:grid-cols-2">
          <legend className="px-1 font-semibold">Origen del acuerdo</legend>
          <label>Origen comercial<select aria-label="Origen comercial" className={input} value={terms.commercialOrigin?.kind??''} onChange={e=>{
            const kind=e.target.value;
            setTerms(t=>{const next={...t};if(kind)next.commercialOrigin={kind:kind as 'existing_service'|'accepted_sale',serviceReference:t.commercialOrigin?.serviceReference??'',originalSaleReference:t.commercialOrigin?.originalSaleReference??''};else delete next.commercialOrigin;
              if(kind!=='existing_service'){delete next.trackingStartsOn;delete next.serviceHistory;}return next;});
          }}><option value="">Pendiente de identificar</option><option value="existing_service">Servicio existente</option><option value="accepted_sale">Venta aceptada</option></select></label>
          <p className="self-end text-sm text-indigo-950">El servicio existente se incorpora con su historial. Una mensualidad, factura o pago se conserva dentro del acuerdo.</p>
          {terms.commercialOrigin?<>
            <label>Referencia estable del servicio<input className={input} maxLength={200} value={terms.commercialOrigin.serviceReference} onChange={e=>field('commercialOrigin',{...terms.commercialOrigin!,serviceReference:e.target.value})}/></label>
            <label>Referencia de la venta original{terms.commercialOrigin.kind==='existing_service'?' (opcional)':''}<input className={input} maxLength={500} value={terms.commercialOrigin.originalSaleReference} onChange={e=>field('commercialOrigin',{...terms.commercialOrigin!,originalSaleReference:e.target.value})}/></label>
            <p className="text-sm text-indigo-950 sm:col-span-2">Usa una referencia interna estable por servicio del cliente. La referencia de venta es documental; puede identificar una oportunidad, propuesta o aceptación existente. El origen se conserva al activar.</p>
          </>:null}
          {terms.commercialOrigin?.kind==='existing_service'?<>
            <label>Inicio del seguimiento en Cotiza<input type="date" className={input} value={terms.trackingStartsOn??''} onChange={e=>field('trackingStartsOn',e.target.value||null)}/></label>
            <label>Servicio iniciado antes de<input type="date" className={input} value={terms.serviceHistory?.startedBefore??''} onChange={e=>field('serviceHistory',{startedBefore:e.target.value||null,evidence:terms.serviceHistory?.evidence??''})}/></label>
            <label className="sm:col-span-2">Evidencia del antecedente histórico<textarea className={input} rows={2} maxLength={2000} value={terms.serviceHistory?.evidence??''} onChange={e=>field('serviceHistory',{startedBefore:terms.serviceHistory?.startedBefore??null,evidence:e.target.value})}/></label>
            <p className="text-sm text-indigo-950 sm:col-span-2">«Inicio del seguimiento» es la fecha del primer periodo que registrarás en Cotiza. Si no conoces el día exacto en que comenzó el servicio, registra desde cuándo sabes que ya existía y deja vacío el inicio del contrato.</p>
          </>:null}
        </fieldset>
        <fieldset disabled={locked||periodPending} className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 font-semibold">Cliente y contratación</legend>
          <label>Nombre del servicio<input required minLength={3} maxLength={150} className={input} value={terms.title} onChange={e=>field('title',e.target.value)}/></label>
          <RecurringClientPicker key={`${tenantId}:${selected?.id??'new'}:${detailOpen}`} tenantId={tenantId} clients={workspace?.clients??[]} clientsTruncated={workspace?.clientsTruncated??false} value={terms.clientId} disabled={locked||(!!selected&&selected.status!=='draft')} onChange={changeClient}/>
          <label>Plazo contractual<select aria-label="Plazo contractual" className={input} value={terms.contractKind??''} disabled={!!selected&&selected.status!=='draft'} onChange={e=>field('contractKind',(e.target.value||null) as RecurringTerms['contractKind'])}><option value="">Pendiente de seleccionar</option><option value="month_to_month">Mes a mes, sin plazo mínimo</option><option value="fixed_term">Plazo fijo</option></select></label>
          <p className="self-end text-sm text-zinc-700">El plazo contratado y la frecuencia de facturación se registran por separado. Facturar cada mes no establece un plazo mínimo ni una renovación automática.</p>
          <label>Renovación pactada<select aria-label="Renovación pactada" className={input} value={terms.autoRenew===null?'':String(terms.autoRenew)} onChange={e=>field('autoRenew',e.target.value===''?null:e.target.value==='true')}><option value="">Pendiente</option><option value="false">Sin renovación automática</option><option value="true">Renovación automática pactada</option></select></label>
          <div><label>Inicio del contrato<input type="date" className={input} value={terms.startsOn??''} onChange={e=>field('startsOn',e.target.value||null)}/></label><p className="mt-1 text-sm text-zinc-700">Si no conoces la fecha exacta de un servicio existente, deja este dato vacío y registra su antecedente arriba.</p></div>
          <div><label>Último día del contrato<input type="date" min="2000-01-01" max="2199-12-30" className={input} value={terms.endsOn?shiftDay(terms.endsOn,-1):''} onChange={e=>field('endsOn',e.target.value?shiftDay(e.target.value,1):null)}/></label><p className="mt-1 text-sm text-zinc-700">Si el acuerdo sigue mes a mes sin fecha de término, déjalo vacío.</p></div>
          <div><label>Condiciones vigentes desde<input type="date" className={input} value={terms.effectiveFrom??''} onChange={e=>field('effectiveFrom',e.target.value||null)}/></label><p className="mt-1 text-sm text-zinc-700">Fecha desde la que aplican los precios y condiciones registrados.</p></div>
          <div><label>Preaviso en días (opcional)<input type="number" min={0} max={365} aria-describedby="recurring-notice-help" className={input} value={terms.noticeDays??''} onChange={e=>field('noticeDays',e.target.value===''?null:Number(e.target.value))}/></label><p id="recurring-notice-help" className="mt-1 text-sm text-zinc-700">Completa sólo si existe un plazo pactado; puedes dejarlo vacío.</p></div>
        </fieldset>
        <fieldset disabled={locked||periodPending} className="grid gap-4 sm:grid-cols-2"><legend className="mb-3 font-semibold">Facturación pactada</legend>
          <label>Frecuencia de facturación<select aria-label="Frecuencia de facturación" className={input} value={terms.cadence??''} disabled={!!selected&&selected.status!=='draft'} onChange={e=>{field('cadence',(e.target.value||null) as RecurringTerms['cadence']);setCount(1);}}><option value="">Pendiente de seleccionar</option><option value="monthly">Mensual</option><option value="annual">Anual</option></select></label>
          <p className="self-end text-sm text-zinc-700">Disponibles: servicio mes a mes con facturación mensual y contrato de doce meses con facturación anual. Anual facturado mensualmente: previsto para una etapa posterior.</p>
          <label>Cuándo se factura el periodo<select aria-label="Cuándo se factura el periodo" className={input} value={terms.basis??''} onChange={e=>field('basis',(e.target.value||null) as RecurringTerms['basis'])}><option value="">Pendiente</option><option value="advance">Al inicio del periodo</option><option value="arrears">Al terminar el periodo</option></select></label>
          <div><label>Día en que inicia cada periodo<input type="number" min={1} max={31} className={input} value={terms.anchorDay??''} onChange={e=>field('anchorDay',e.target.value===''?null:Number(e.target.value))}/></label><p className="mt-1 text-sm text-zinc-700">Por ejemplo, escribe 1 si el servicio comienza el primer día de cada mes.</p></div>
          <label>Zona horaria<input className={input} value={terms.timezone} onChange={e=>field('timezone',e.target.value)}/></label>
          <div><label>Plazo de pago en días<input type="number" min={0} max={365} className={input} value={terms.dueDays??''} onChange={e=>field('dueDays',e.target.value===''?null:Number(e.target.value))}/></label><p className="mt-1 text-sm text-zinc-700">Se cuenta desde la fecha programada de preparación. Escribe 0 si no hay días de crédito.</p></div>
          <label>Moneda<select aria-label="Moneda" className={input} value={terms.currency??''} onChange={e=>field('currency',(e.target.value||null) as RecurringTerms['currency'])}><option value="">Pendiente</option>{['MXN','USD','EUR'].map(c=><option key={c}>{c}</option>)}</select></label>
        </fieldset>
        <fieldset disabled={locked||periodPending}><legend className="font-semibold">Partidas por periodo · precio antes de impuestos</legend>
          {terms.lines.map((l,i)=><div key={l.lineId} className="mt-3 grid gap-3 rounded-lg border border-zinc-300 p-3 sm:grid-cols-2">
            {(['description','sku','quantity','unitPrice'] as const).map(k=><label key={k}>{({description:'Descripción',sku:'SKU opcional',quantity:'Cantidad',unitPrice:'Precio unitario'})[k]}<input className={input} inputMode={['quantity','unitPrice'].includes(k)?'decimal':'text'} value={l[k]??''} onChange={e=>field('lines',terms.lines.map((line,j)=>i===j?{...line,[k]:e.target.value===''&&k!=='description'?null:e.target.value}:line))}/></label>)}
            <button type="button" className={button} onClick={()=>field('lines',terms.lines.filter((_,j)=>j!==i))}>Quitar partida {i+1}</button>
          </div>)}
          <button type="button" className={`${button} mt-3`} disabled={terms.lines.length>=50} onClick={()=>field('lines',[...terms.lines,{lineId:crypto.randomUUID(),description:'',sku:null,quantity:null,unitPrice:null}])}>Agregar partida</button>
        </fieldset>
        <fieldset disabled={locked||periodPending} className="space-y-3 rounded-lg border border-zinc-300 p-4">
          <legend className="px-1 font-semibold">Documentos y destinatario · decisión de la empresa</legend>
          <p className="text-sm text-zinc-700">Cada documento se elige por separado para este acuerdo. El recibo es opcional, incluso en servicios mensuales. Estas preferencias se guardan; esta etapa no emite ni envía documentos.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={documents.invoice} onChange={e=>documentField('invoice',e.target.checked)}/>Factura por periodo</label>
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={documents.collectionNotice} onChange={e=>documentField('collectionNotice',e.target.checked)}/>Aviso de cobro opcional</label>
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={documents.paymentReceipt} onChange={e=>documentField('paymentReceipt',e.target.checked)}/>Recibo de pago opcional</label>
          </div>
          <p className="text-sm text-zinc-700">Si la empresa elige recibo de pago, se prepara cuando el pago esté confirmado. La factura mensual puede ser el único documento para el cliente.</p>
          <button type="button" className={button} onClick={()=>field('documents',{invoice:true,collectionNotice:false,paymentReceipt:false,delivery:'assigned_contact',recipientContactId:documents.recipientContactId})}>Usar sólo factura para el administrador</button>
          {hasRecurringDocuments(documents)?<label className="block">Entrega prevista<select aria-label="Entrega prevista" className={input} value={documents.delivery} onChange={e=>field('documents',{...documents,delivery:e.target.value as RecurringDocumentPolicy['delivery'],recipientContactId:null})}><option value="manual">Entrega gestionada por la empresa</option><option value="assigned_contact">Al administrador asignado de este cliente</option></select></label>:null}
          {needsContact?<>
            <label className="block">Administrador destinatario<select aria-label="Administrador destinatario" className={input} value={documents.recipientContactId??''} disabled={!terms.clientId||billingContacts?.clientId!==terms.clientId||!!billingContacts?.error} onChange={e=>documentField('recipientContactId',e.target.value||null)}>
              <option value="">Seleccionar contacto del cliente</option>
              {documents.recipientContactId&&!billingContacts?.items.some(c=>c.id===documents.recipientContactId)?<option value={documents.recipientContactId}>Destinatario guardado · verificar contacto</option>:null}
              {(billingContacts?.clientId===terms.clientId?billingContacts.items:[]).map(c=><option key={c.id} value={c.id}>{c.name} · {c.email}</option>)}
            </select></label>
            <p className="text-sm text-zinc-700">{!terms.clientId?'Selecciona primero el cliente.':billingContacts?.clientId!==terms.clientId?'Consultando contactos del cliente…':billingContacts.error??(!billingContacts.items.length?'Este cliente necesita un contacto con correo en su ficha.':'Selecciona expresamente al administrador que recibirá los documentos.')} La selección no autoriza un envío.</p>
          </>:null}
        </fieldset>
        <fieldset disabled={locked||periodPending} className="space-y-2">
          <legend className="font-semibold">Notas comerciales</legend>
          <label className="block">Condiciones y observaciones opcionales<textarea className={input} rows={3} maxLength={4000} value={terms.commercialNotes??''} onChange={e=>field('commercialNotes',e.target.value)}/></label>
          <button type="button" className={button} disabled={(terms.commercialNotes?.length??0)+PRICE_CHANGE_COMMERCIAL_NOTE.length+2>4000||terms.commercialNotes?.includes(PRICE_CHANGE_COMMERCIAL_NOTE)} onClick={()=>field('commercialNotes',[terms.commercialNotes,PRICE_CHANGE_COMMERCIAL_NOTE].filter(Boolean).join('\n\n'))}>Agregar aviso sobre cambios de precio</button>
        </fieldset>
        <label className="block">Referencia de aceptación o contratación<textarea aria-label="Referencia de aceptación o contratación" className={input} rows={3} maxLength={2000} value={terms.acceptanceEvidence} disabled={locked||periodPending} onChange={e=>field('acceptanceEvidence',e.target.value)}/></label>
        <button disabled={locked||periodPending||!workspace} className={`${button} bg-zinc-900 text-white`}>{selected?.status==='active'||selected?.status==='paused'?'Guardar revisión futura':'Guardar borrador'}</button>
      </form>
      {dirty?<p className="mt-3 text-sm text-amber-950">{selected?.status==='draft'?'Hay cambios sin guardar. Puedes guardar el borrador o completar los datos y activar.':'Guarda los cambios antes de decidir o registrar periodos.'}</p>:null}
      {selected?.status==='draft'?<fieldset ref={decisionSection} tabIndex={-1} disabled={busy||uncertain||periodPending} className="mt-5 space-y-3 border-t border-zinc-300 pt-4">
        <legend className="font-semibold">Activar para facturar</legend>
        <p className="text-sm text-zinc-700">La activación guarda tus cambios y usa la referencia de aceptación registrada en el acuerdo. Después podrás elegir el mes a facturar.</p>
        {error?<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3">{error}</p>:null}
        {needsAttention?<p className="text-sm text-amber-950">Aún hay datos por completar o revisar. Puedes verlos y corregirlos arriba.</p>:<p className="text-sm text-emerald-800">Los datos necesarios están completos.</p>}
        <button type="button" className={`${button} bg-blue-900 text-white`} onClick={activate}>{needsAttention?'Ver qué falta para activar':dirty?'Guardar y activar':'Activar acuerdo'}</button>
        <details><summary className="min-h-11 cursor-pointer py-2 text-sm">Descartar este borrador</summary>
          <p className="text-sm">El borrador quedará cerrado y se conservará en el historial.</p>
          <label className="block">Motivo para descartar el borrador<input className={input} value={evidence} maxLength={2000} onChange={e=>setEvidence(e.target.value)}/></label>
          <button type="button" className={`${button} mt-2`} disabled={dirty||evidence.trim().length<3} onClick={()=>void act({action:'end',id:selected.id,expectedRevision:selected.revision,evidence})}>Terminar acuerdo</button>
        </details>
      </fieldset>:selected&&selected.status!=='ended'?<fieldset ref={decisionSection} tabIndex={-1} disabled={busy||uncertain||dirty||periodPending} className="mt-5 space-y-3 border-t border-zinc-300 pt-4"><legend className="font-semibold">{selected.status==='active'?'Pausar o terminar el acuerdo':'Reanudar o terminar el acuerdo'}</legend>
        <p className="text-sm text-zinc-700">{selected.status==='active'?'Pausar detiene el registro de nuevos periodos y conserva la vigencia y los periodos ya registrados.':annualResume?'La reanudación anual usa la fecha de hoy y no extiende el contrato.':'Elige la fecha desde la que volverás a registrar periodos y explica el motivo en la nota.'}</p>
        <label className="block">Nota para el historial<input className={input} value={evidence} maxLength={2000} onChange={e=>setEvidence(e.target.value)}/></label>
        <div className="flex flex-wrap gap-3">{(selected.status==='active'?['pause','end']:['resume','end']).map(action=><button key={action} className={button} disabled={evidence.trim().length<3} onClick={()=>void act(action==='resume'?{action:'resume',id:selected.id,expectedRevision:selected.revision,resumeOn:from,evidence}:{action:action as 'pause'|'end',id:selected.id,expectedRevision:selected.revision,evidence})}>{({pause:'Pausar',resume:annualResume?'Reanudar vigencia anual':'Reanudar desde fecha seleccionada',end:'Terminar acuerdo'})[action]}</button>)}</div>
      </fieldset>:null}
    </section>
    {selected?<section id="meses-facturar" ref={calendarSection} tabIndex={-1} className="scroll-mt-4 rounded-xl border border-zinc-300 bg-white p-4 focus:outline-indigo-600"><h2 className="text-xl font-semibold">Meses a facturar</h2>
      <p className="mt-2 text-sm font-semibold text-indigo-950">Todos los periodos pertenecen a {selected.number}. Registrar meses conserva la misma suscripción.</p>
      <p className="mt-1 text-sm text-zinc-700">Cada fila identifica el servicio que cubrirá una factura. Registra un periodo y pulsa «Preparar factura» para revisar sus conceptos y generar la prefactura.</p>
      {selected.status==='draft'?<div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3"><p>Primero completa y activa el acuerdo. Después podrás elegir el mes que vas a facturar.</p><button type="button" className={`${button} mt-2`} disabled={locked} onClick={()=>pending.length?focusTerm(termInputs[pending[0]]??'Nombre del servicio'):focusSection(decisionSection.current)}>{pending.length?'Completar datos del acuerdo':'Revisar activación del acuerdo'}</button></div>:null}
      {selected.status==='paused'?<p className="mt-3 text-amber-950">El acuerdo está pausado. Reanúdalo con evidencia para registrar más periodos; los meses existentes conservan su información.</p>:null}
      {periodPending?<p className="mt-3 text-sm text-amber-950">Termina la operación o guarda los cambios del borrador antes de cambiar de mes o registrar otro.</p>:null}
      {selected.status!=='draft'&&selected.status!=='ended'?<>
      <p className="mt-2 text-sm text-zinc-700">Fechas en {selected.terms.timezone}. El fin indica el primer día del periodo siguiente.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3"><label>{annualResume?'Fecha de reanudación anual':'Inicio de periodo o reanudación'}<input type="date" className={input} value={from} readOnly={annualResume} disabled={busy||uncertain||periodPending} onChange={e=>setFrom(e.target.value)}/></label><label>Número de periodos<input type="number" min={1} max={24} className={input} value={count} disabled={busy||uncertain||periodPending} onChange={e=>setCount(Number(e.target.value))}/></label><button className={`${button} bg-blue-900 text-white`} disabled={busy||uncertain||dirty||periodPending||selected.status!=='active'||!from} onClick={()=>void act({action:'generate',id:selected.id,expectedRevision:selected.revision,from,count})}>Registrar y continuar a factura</button></div>
      </>:null}
      {selected.periods.length?<div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><caption className="mb-2 text-left">Meses de servicio · elige uno para continuar a su factura · últimos 120</caption><thead><tr>{['Inicio de cobertura','Hasta (sin incluir)','Preparar desde','Pago esperado','Acción'].map(t=><th className="p-2" key={t} scope="col">{t}</th>)}</tr></thead><tbody>{selected.periods.map(period=><tr className="border-t border-zinc-200" key={period.start}><td className="p-2 whitespace-nowrap">{day(period.start)}</td><td className="p-2 whitespace-nowrap">{day(period.end)}</td><td className="p-2 whitespace-nowrap">{day(period.prepareOn)}</td><td className="p-2 whitespace-nowrap">{day(period.dueOn)}</td><td className="p-2"><button type="button" className={`${button} bg-blue-900 text-white`} aria-label={`Preparar factura de ${month(period.start)}`} disabled={locked||dirty||periodPending} onClick={()=>openPeriod(period.start)}>Preparar factura</button></td></tr>)}</tbody></table></div>:<p className="mt-3">Aún no hay meses registrados para facturar.</p>}
    </section>:null}
    {selected&&selected.status!=='draft'?<div id="facturacion-periodos" ref={billingSection} tabIndex={-1} className="scroll-mt-4 rounded focus:outline-2 focus:outline-offset-4 focus:outline-indigo-600"><RecurringBillingPanel key={`${selected.id}:${selected.revision}:${selected.periods.map(p=>p.start).join(',')}:${periodStart??''}`} tenantId={tenantId} agreementId={selected.id} revision={selected.revision} locked={locked||dirty} initialPeriodStart={periodStart??undefined} onPendingChange={setPeriodPending}/></div>:null}
  </div>;
}

