// @vitest-environment jsdom
import React,{act,useState} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {RecurringClientPicker} from './recurring-client-picker';
vi.mock('next/link',()=>({default:({href,children}:{href:string;children:React.ReactNode})=><a href={href}>{children}</a>}));
let root:Root,host:HTMLDivElement;const fetcher=vi.fn(),changed=vi.fn(),submitted=vi.fn();
const promo={id:'promo',name:'PROMO A&A',rfc:'PAA190121DQ2'};
function Picker({missing=false,disabled=false}:{missing?:boolean;disabled?:boolean}) {
 const [value,setValue]=useState<string|null>(missing?'remote':'promo');
 return <form onSubmit={event=>{event.preventDefault();submitted();}}><RecurringClientPicker tenantId="tenant-a" clients={[promo]} clientsTruncated={false} value={value} disabled={disabled} onChange={id=>{changed(id);setValue(id);}}/></form>;
}
const input=()=>host.querySelector<HTMLInputElement>('[role="combobox"]')!;
const list=()=>host.querySelector('[role="listbox"]');
const option=(name:string)=>[...host.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(item=>item.textContent?.includes(name))!;
async function search(value:string) {await act(async()=>{input().focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(),value);input().dispatchEvent(new Event('input',{bubbles:true}));});}
async function key(value:string){await act(async()=>{input().dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}));});}
async function debounce(){await act(async()=>{await vi.advanceTimersByTimeAsync(250);});}
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',fetcher);fetcher.mockReset();changed.mockReset();submitted.mockReset();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();vi.useRealTimers();});
it('starts closed, searches by RFC, selects the clicked account and closes with its name visible',async()=>{
 await act(async()=>root.render(<Picker/>));expect(list()).toBeNull();expect(input().value).toBe('PROMO A&A');expect(input().getAttribute('aria-expanded')).toBe('false');expect(fetcher).not.toHaveBeenCalled();
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({clients:[{id:'remote',name:'Cuenta fuera de la primera página',rfc:'REM010101AAA'}],selectedClient:promo,clientsTruncated:false})});
 await search('REM010101AAA');await debounce();
 expect(fetcher.mock.calls[0][0]).toBe('/api/recurring-services?clientsOnly=REM010101AAA&selectedClientId=promo');expect(fetcher.mock.calls[0][1].headers).toEqual({'X-Tenant-Context':'tenant-a'});
 expect(list()?.textContent).toContain('Cuenta fuera de la primera página');expect(changed).not.toHaveBeenCalled();
 await act(async()=>option('Cuenta fuera de la primera página').click());
 expect(changed).toHaveBeenCalledWith('remote');expect(list()).toBeNull();expect(input().getAttribute('aria-expanded')).toBe('false');expect(input().value).toBe('Cuenta fuera de la primera página');expect(host.textContent).toContain('Cuenta seleccionada: Cuenta fuera de la primera página');expect(submitted).not.toHaveBeenCalled();
});
it('closes and confirms the current account when it is chosen again',async()=>{
 await act(async()=>root.render(<Picker/>));await act(async()=>input().focus());expect(list()).not.toBeNull();
 await act(async()=>option('PROMO A&A').click());expect(changed).toHaveBeenCalledWith('promo');expect(list()).toBeNull();expect(input().value).toBe('PROMO A&A');
});
it('supports arrow keys and Enter without submitting the agreement form',async()=>{
 await act(async()=>root.render(<Picker/>));await act(async()=>input().focus());await key('ArrowDown');await key('Enter');
 expect(changed).toHaveBeenCalledWith('promo');expect(list()).toBeNull();expect(submitted).not.toHaveBeenCalled();
 await key('ArrowDown');expect(list()).not.toBeNull();await key('Escape');expect(list()).toBeNull();expect(input().value).toBe('PROMO A&A');
});
it('closes with Escape, Tab or an outside click without changing the account',async()=>{
 await act(async()=>root.render(<Picker/>));await search('consulta sin confirmar');await key('Escape');expect(list()).toBeNull();expect(input().value).toBe('PROMO A&A');
 await key('ArrowDown');await key('Tab');expect(list()).toBeNull();
 await key('ArrowDown');await act(async()=>document.body.dispatchEvent(new Event('pointerdown',{bubbles:true})));expect(list()).toBeNull();expect(changed).not.toHaveBeenCalled();
});
it('keeps the linked account after empty results and failed searches',async()=>{
 await act(async()=>root.render(<Picker/>));
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({clients:[],selectedClient:promo,clientsTruncated:false})});await search('sin coincidencias');await debounce();
 expect(host.textContent).toContain('Sin coincidencias');expect(host.textContent).toContain('Cuenta seleccionada: PROMO A&A');expect(changed).not.toHaveBeenCalled();
 fetcher.mockRejectedValueOnce(new TypeError('Consulta interrumpida'));await search('otra búsqueda');await debounce();
 expect(host.querySelector('[role="alert"]')?.textContent).toContain('Conservamos la cuenta seleccionada');await key('Escape');expect(input().value).toBe('PROMO A&A');expect(changed).not.toHaveBeenCalled();
});
it('ignores late responses after a newer query completes',async()=>{
 await act(async()=>root.render(<Picker/>));let resolve!:(result:unknown)=>void;
 fetcher.mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));await search('vieja');await debounce();const firstSignal=fetcher.mock.calls[0][1].signal;
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({clients:[{id:'new',name:'Resultado reciente'}],selectedClient:promo,clientsTruncated:false})});await search('reciente');await debounce();
 await act(async()=>resolve({ok:true,json:async()=>({clients:[{id:'old',name:'Resultado obsoleto'}],selectedClient:promo,clientsTruncated:false})}));
 expect(firstSignal.aborted).toBe(true);expect(list()?.textContent).toContain('Resultado reciente');expect(list()?.textContent).not.toContain('Resultado obsoleto');
});
it('resolves a linked account outside the initial page without opening a disabled selector',async()=>{
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({clients:[promo],selectedClient:{id:'remote',name:'Cuenta ya vinculada'},clientsTruncated:true})});
 await act(async()=>root.render(<Picker missing disabled/>));await debounce();expect(input().value).toBe('Cuenta ya vinculada');expect(input().disabled).toBe(true);expect(list()).toBeNull();expect(changed).not.toHaveBeenCalled();
});
