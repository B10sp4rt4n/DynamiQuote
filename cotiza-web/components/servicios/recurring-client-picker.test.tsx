// @vitest-environment jsdom
import React,{act,useState} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {RecurringClientPicker} from './recurring-client-picker';
vi.mock('next/link',()=>({default:({href,children}:{href:string;children:React.ReactNode})=><a href={href}>{children}</a>}));
let root:Root,host:HTMLDivElement;const fetcher=vi.fn(),changed=vi.fn();
const promo={id:'promo',name:'PROMO A&A',rfc:'PAA190121DQ2'};
function Picker({missing=false,disabled=false}:{missing?:boolean;disabled?:boolean}) {
 const [value,setValue]=useState<string|null>(missing?'remote':'promo');
 return <RecurringClientPicker tenantId="tenant-a" clients={[promo]} clientsTruncated={false} value={value} disabled={disabled} onChange={id=>{changed(id);setValue(id);}}/>;
}
const list=()=>host.querySelector('select')!;
async function search(value:string) {await act(async()=>{const input=host.querySelector('input')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});}
async function debounce(){await act(async()=>{await vi.advanceTimersByTimeAsync(250);});}
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',fetcher);fetcher.mockReset();changed.mockReset();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();vi.useRealTimers();});
it('shows a visible account list and searches automatically without replacing the existing selection',async()=>{
 await act(async()=>root.render(<Picker/>));expect(list().size).toBeGreaterThan(1);expect(host.textContent).toContain('Cuenta seleccionada: PROMO A&A');expect(fetcher).not.toHaveBeenCalled();
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({clients:[{id:'remote',name:'Cuenta fuera de la primera página',rfc:'REM010101AAA'}],selectedClient:promo,clientsTruncated:false})});
 await search('REM010101AAA');await debounce();
 expect(fetcher.mock.calls[0][0]).toBe('/api/recurring-services?clientsOnly=REM010101AAA&selectedClientId=promo');expect(fetcher.mock.calls[0][1].headers).toEqual({'X-Tenant-Context':'tenant-a'});
 expect(list().textContent).toContain('Cuenta fuera de la primera página');expect(list().value).toBe('promo');expect(changed).not.toHaveBeenCalled();
 await act(async()=>{list().value='remote';list().dispatchEvent(new Event('change',{bubbles:true}));});
 expect(changed).toHaveBeenCalledWith('remote');expect(list().value).toBe('remote');expect(host.textContent).toContain('Cuenta seleccionada: Cuenta fuera de la primera página');
});
it('keeps the linked account after empty results and failed searches',async()=>{
 await act(async()=>root.render(<Picker/>));
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({clients:[],selectedClient:promo,clientsTruncated:false})});await search('sin coincidencias');await debounce();
 expect(host.textContent).toContain('Sin coincidencias');expect(list().value).toBe('promo');expect(changed).not.toHaveBeenCalled();
 fetcher.mockRejectedValueOnce(new TypeError('Consulta interrumpida'));await search('otra búsqueda');await debounce();
 expect(host.querySelector('[role="alert"]')?.textContent).toContain('Conservamos la cuenta seleccionada');expect(list().value).toBe('promo');expect(changed).not.toHaveBeenCalled();
});
it('ignores late responses after a newer query completes',async()=>{
 await act(async()=>root.render(<Picker/>));let resolve!:(result:unknown)=>void;
 fetcher.mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));await search('vieja');await debounce();
 const firstSignal=fetcher.mock.calls[0][1].signal;
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({clients:[{id:'new',name:'Resultado reciente'}],selectedClient:promo,clientsTruncated:false})});await search('reciente');await debounce();
 await act(async()=>resolve({ok:true,json:async()=>({clients:[{id:'old',name:'Resultado obsoleto'}],selectedClient:promo,clientsTruncated:false})}));
 expect(firstSignal.aborted).toBe(true);expect(list().textContent).toContain('Resultado reciente');expect(list().textContent).not.toContain('Resultado obsoleto');
});
it('resolves the name of an already linked account outside the initial page even when editing is disabled',async()=>{
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({clients:[promo],selectedClient:{id:'remote',name:'Cuenta ya vinculada'},clientsTruncated:true})});
 await act(async()=>root.render(<Picker missing disabled/>));await debounce();
 expect(host.textContent).toContain('Cuenta seleccionada: Cuenta ya vinculada');expect(list().disabled).toBe(true);expect(list().value).toBe('remote');expect(changed).not.toHaveBeenCalled();
});
