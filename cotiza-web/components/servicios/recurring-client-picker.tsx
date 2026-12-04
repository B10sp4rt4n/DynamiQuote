"use client";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import type { RecurringClient, RecurringClientSearch } from "@/lib/domain/recurring-services";

const control="mt-1 min-h-11 w-full rounded-lg border border-zinc-400 bg-white px-3 py-2 text-zinc-950 disabled:bg-zinc-100";
const matches=(client:RecurringClient,query:string)=>`${client.name} ${client.rfc??''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase());

export function RecurringClientPicker({tenantId,clients,clientsTruncated,value,disabled,onChange}:{
  tenantId:string;clients:RecurringClient[];clientsTruncated:boolean;value:string|null;disabled:boolean;onChange:(id:string|null)=>void;
}) {
  const [search,setSearch]=useState('');
  const [known,setKnown]=useState<RecurringClient[]>([]);
  const [result,setResult]=useState<(RecurringClientSearch & {query:string;error?:string})|null>(null);
  const helpId=useId(),query=search.trim();
  const selected=[...clients,...known].find(client=>client.id===value);
  const initialEnough=query===''&&clients.length>0&&(!value||clients.some(client=>client.id===value));
  useEffect(()=>{
    if(initialEnough)return;
    const abort=new AbortController();
    const timer=setTimeout(async()=>{
      try {
        const params=new URLSearchParams({clientsOnly:query,...(value?{selectedClientId:value}:{})});
        const response=await fetch(`/api/recurring-services?${params}`,{headers:{'X-Tenant-Context':tenantId},cache:'no-store',signal:abort.signal});
        const data=await response.json();
        if(!response.ok)throw Error(data.error??'No se pudieron consultar las cuentas');
        if(abort.signal.aborted)return;
        const found=data as RecurringClientSearch;
        setKnown(previous=>[...new Map([...previous,...found.clients,...(found.selectedClient?[found.selectedClient]:[])].map(client=>[client.id,client])).values()]);
        setResult({...found,query});
      }catch(error){if(!abort.signal.aborted)setResult({query,clients:[],clientsTruncated:false,selectedClient:null,error:error instanceof Error?error.message:'No se pudieron consultar las cuentas'});}
    },250);
    return()=>{clearTimeout(timer);abort.abort();};
  },[tenantId,query,value,initialEnough]);
  const current=result?.query===query?result:null;
  const visible=current&&!current.error?current.clients:[...new Map([...clients,...known].filter(client=>matches(client,query)).map(client=>[client.id,client])).values()];
  const options=selected&&!visible.some(client=>client.id===value)?[selected,...visible]:visible;
  const pending=!initialEnough&&!current;
  return <div className="min-w-0 sm:col-span-2">
    <label>Buscar cuenta<input type="search" maxLength={150} autoComplete="off" className={control} value={search} disabled={disabled} placeholder="Nombre o RFC" aria-describedby={helpId} onChange={event=>setSearch(event.target.value)}/></label>
    <p id={helpId} className="mt-1 text-sm text-zinc-700">Escribe el nombre o RFC y selecciona una cuenta en la lista.</p>
    <p className="mt-2 font-semibold">Cuenta seleccionada: {selected?.name??(value?'Consultando cuenta vinculada…':'Pendiente de seleccionar')}</p>
    <label className="mt-2 block">Cliente<select aria-label="Cliente" size={Math.max(3,Math.min(6,options.length+1))} className={`${control} min-h-32`} value={value??''} disabled={disabled} onChange={event=>{onChange(event.target.value||null);setSearch('');}}>
      <option value="">Pendiente de seleccionar</option>
      {value&&!selected?<option value={value}>Cuenta vinculada al acuerdo</option>:null}
      {options.map(client=><option key={client.id} value={client.id}>{client.id===value?'✓ ':''}{client.name}{client.rfc?` · ${client.rfc}`:''}</option>)}
    </select></label>
    <p role="status" className="mt-1 text-sm text-zinc-700">{pending?'Buscando cuentas…':visible.length===0?'Sin coincidencias. Prueba con otro nombre o RFC.':`${visible.length} cuenta(s) disponible(s).`}{(current?.clientsTruncated??clientsTruncated)?' Hay más cuentas; afina la búsqueda.':''}</p>
    {current?.error?<p role="alert" className="mt-1 text-sm text-red-800">{current.error}. Conservamos la cuenta seleccionada y los datos del acuerdo.</p>:null}
    {disabled?<p className="mt-1 text-sm text-zinc-700">La cuenta se conserva al activar el acuerdo.</p>:null}
    <Link className="inline-flex min-h-11 items-center text-sm text-blue-800 underline" href="/configuracion/clientes">Dar de alta o revisar cuentas</Link>
  </div>;
}
