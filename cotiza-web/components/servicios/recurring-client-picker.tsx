"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { RecurringClient, RecurringClientSearch } from "@/lib/domain/recurring-services";

const control="mt-1 min-h-11 w-full rounded-lg border border-zinc-400 bg-white px-3 py-2 text-zinc-950 disabled:bg-zinc-100";
const matches=(client:RecurringClient,query:string)=>`${client.name} ${client.rfc??''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase());

export function RecurringClientPicker({tenantId,clients,clientsTruncated,value,disabled,onChange}:{
  tenantId:string;clients:RecurringClient[];clientsTruncated:boolean;value:string|null;disabled:boolean;onChange:(id:string|null)=>void;
}) {
  const [search,setSearch]=useState('');
  const [open,setOpen]=useState(false),[highlighted,setHighlighted]=useState<string|null>(null);
  const [known,setKnown]=useState<RecurringClient[]>([]);
  const [result,setResult]=useState<(RecurringClientSearch & {query:string;error?:string})|null>(null);
  const helpId=useId(),listId=useId(),inputId=useId(),query=search.trim();
  const container=useRef<HTMLDivElement>(null),searchInput=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
  const selected=[...clients,...known].find(client=>client.id===value);
  const initialEnough=query===''&&clients.length>0&&(!value||!!selected);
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
  const pending=!initialEnough&&!current;
  const activeIndex=visible.findIndex(client=>client.id===highlighted);
  const expanded=open&&!disabled;
  function close(){setOpen(false);setSearch('');setHighlighted(null);}
  function choose(client:RecurringClient){
    onChange(client.id);
    searchInput.current?.focus();
    close();
  }
  function show(){if(disabled)return;setSearch('');setHighlighted(value);setOpen(true);}
  function keyDown(event:KeyboardEvent<HTMLInputElement>){
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();return;}
    if(event.key==='Tab'){close();return;}
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();
      if(!open){show();return;}
      const next=event.key==='ArrowDown'?Math.min(visible.length-1,activeIndex+1):activeIndex<0?visible.length-1:Math.max(0,activeIndex-1);
      setHighlighted(visible[next]?.id??null);return;
    }
    if(event.key==='Enter'&&open){event.preventDefault();if(visible.length)choose(visible[Math.max(0,activeIndex)]);return;}
    if(!open&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&(event.key.length===1||event.key==='Backspace')){
      event.preventDefault();setSearch(event.key==='Backspace'?'':event.key);setHighlighted(null);setOpen(true);
    }
  }
  useEffect(()=>{
    if(!open)return;
    function outside(event:PointerEvent){if(event.target instanceof Node&&!container.current?.contains(event.target))close();}
    document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);
  },[open]);
  useEffect(()=>{if(expanded)list.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView?.({block:'nearest'});},[expanded,highlighted]);
  return <div ref={container} className="relative min-w-0 sm:col-span-2" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))close();}}>
    <label htmlFor={inputId}>Buscar cuenta</label>
    <div className="relative">
      <input ref={searchInput} id={inputId} type="text" role="combobox" aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded?listId:undefined} aria-activedescendant={expanded&&activeIndex>=0?`${listId}-${activeIndex}`:undefined}
        maxLength={150} autoComplete="off" className={`${control} pr-14`} value={expanded?search:selected?.name??''} disabled={disabled} placeholder="Selecciona una cuenta · nombre o RFC" aria-describedby={helpId}
        onFocus={show} onClick={()=>{if(!open)show();}} onKeyDown={keyDown} onChange={event=>{setSearch(event.target.value);setHighlighted(null);setOpen(true);}}/>
      <button type="button" aria-label={expanded?'Cerrar selector de cuentas':'Elegir o cambiar cuenta'} aria-expanded={expanded} aria-controls={expanded?listId:undefined} className="absolute bottom-0 right-0 flex min-h-11 w-12 items-center justify-center rounded-r-lg text-zinc-900 disabled:text-zinc-500" disabled={disabled}
        onMouseDown={event=>event.preventDefault()} onClick={()=>{if(expanded)close();else{searchInput.current?.focus();show();}}}><span aria-hidden="true">{expanded?'▴':'▾'}</span></button>
      {expanded?<div className="absolute inset-x-0 top-full z-20 mt-1 rounded-lg border border-zinc-400 bg-white p-1 shadow-lg">
        <div ref={list} id={listId} role="listbox" aria-label="Cuentas disponibles" className="max-h-64 overflow-y-auto">
          {visible.map((client,index)=><button key={client.id} id={`${listId}-${index}`} type="button" role="option" aria-label={`${client.name}${client.rfc?` · ${client.rfc}`:''}`} aria-selected={client.id===value} data-active={client.id===highlighted} tabIndex={-1}
            className={`block min-h-11 w-full rounded px-3 py-2 text-left break-words ${client.id===highlighted?'bg-blue-100':'hover:bg-zinc-100'} ${client.id===value?'font-semibold text-blue-950':'text-zinc-950'}`}
            onMouseDown={event=>event.preventDefault()} onClick={()=>choose(client)}><span>{client.name}</span>{client.rfc?<span className="ml-2 text-sm text-zinc-600">{client.rfc}</span>:null}{client.id===value?<span aria-hidden="true" className="ml-2">✓</span>:null}</button>)}
        </div>
        <p role="status" className="px-3 py-2 text-sm text-zinc-700">{pending?'Buscando cuentas…':visible.length===0?'Sin coincidencias. Prueba con otro nombre o RFC.':`${visible.length} cuenta(s) disponible(s).`}{(current?.clientsTruncated??clientsTruncated)?' Hay más cuentas; afina la búsqueda.':''}</p>
        {current?.error?<p role="alert" className="px-3 py-2 text-sm text-red-800">{current.error}. Conservamos la cuenta seleccionada y los datos del acuerdo.</p>:null}
      </div>:null}
    </div>
    <p id={helpId} className="mt-1 text-sm text-zinc-700">Busca por nombre o RFC y pulsa la cuenta que quieres usar. La elección se guarda con el acuerdo.</p>
    <p className="mt-2 font-semibold">Cuenta seleccionada: {selected?.name??(value?'Consultando cuenta vinculada…':'Pendiente de seleccionar')}</p>
    {disabled?<p className="mt-1 text-sm text-zinc-700">La cuenta se conserva al activar el acuerdo.</p>:null}
    <Link className="inline-flex min-h-11 items-center text-sm text-blue-800 underline" href="/configuracion/clientes">Dar de alta o revisar cuentas</Link>
  </div>;
}
