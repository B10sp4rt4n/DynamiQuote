// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {RecurringPreparationPanel} from './recurring-preparation-panel';
vi.mock('./recurring-invoice-panel',()=>({RecurringInvoicePanel:()=>null}));
import type {PreparationWorkspace,PreparedPeriod} from '@/lib/domain/recurring-preparation';
let root:Root,host:HTMLDivElement;const fetcher=vi.fn();
const draft=(revision=1,mode:PreparedPeriod['mode']='automatic',status:PreparedPeriod['status']='pending_review'):PreparedPeriod=>({schemaVersion:1,start:'2030-01-01',end:'2030-02-01',termsRevision:1,revision,mode,status,vatRate:'0.16',paymentMethod:'PUE',paymentForm:'03',
 lines:[{lineId:'line-1',sku:'NP EXACTO 01',description:'Licencia mensual',quantity:'16',unitPrice:'80',claveProdServ:'81112501',claveUnidad:'E48',unidad:'Servicio',objetoImp:'02'}],notes:'Servicio enero 2030.',sourceFingerprint:'a'.repeat(64),updatedAt:'2030-01-01T14:00:00Z',updatedBy:'synthetic',approvedAt:status==='approved'?'2030-01-01T15:00:00Z':null,approvedBy:status==='approved'?'synthetic':null});
const workspace=(d=draft()):PreparationWorkspace=>({policy:{enabled:true,vatRate:'0.16',paymentMethod:'PUE',paymentForm:'03'},policyRevision:1,schedulerEnabled:true,periods:[{start:d.start,end:d.end,prepareOn:d.start,termsRevision:1,invoiceLinked:false,draft:d,sourceChanged:false,subtotal:'1280.00',currency:'MXN'}]});
const button=(name:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===name)!;
const respond=(data:PreparationWorkspace)=>fetcher.mockResolvedValueOnce({ok:true,json:async()=>data});
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',fetcher);fetcher.mockReset();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
const mount=async()=>act(async()=>root.render(<RecurringPreparationPanel tenantId="synthetic" agreementId="agreement" revision={2} locked={false}/>));
it('opens the month chosen in the calendar and offers manual preparation while automation remains optional',async()=>{
 const data=workspace(),second={...data.periods[0],start:'2030-02-01',end:'2030-03-01',draft:null};data.periods.push(second);data.policy={enabled:false,vatRate:'0.16',paymentMethod:'PPD',paymentForm:'99'};
 respond(data);await act(async()=>root.render(<RecurringPreparationPanel tenantId="synthetic" agreementId="agreement" revision={2} locked={false} initialPeriodStart="2030-02-01"/>));
 expect((host.querySelector('[aria-label="Periodo a revisar"]') as HTMLSelectElement).value).toBe('2030-02-01');expect(host.querySelector('details')!.open).toBe(false);expect(fetcher).toHaveBeenCalledTimes(1);
 const next=structuredClone(data);next.periods[1].draft={...draft(1,'manual'),start:'2030-02-01',end:'2030-03-01',paymentMethod:'PPD',paymentForm:'99'};
 respond(next);await act(async()=>button('Preparar borrador de este mes').click());
 expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({action:'takeover',start:'2030-02-01',expectedRevision:0});expect(next.policy?.enabled).toBe(false);
 expect((host.querySelector('[aria-label="Método de este periodo"]') as HTMLSelectElement).value).toBe('PPD');expect(fetcher.mock.calls.some(([,init])=>init.body?.includes('stamp'))).toBe(false);
});
it('tells the agreement when period edits are pending so calendar navigation can preserve them',async()=>{
 const pending=vi.fn();respond(workspace(draft(2,'manual')));await act(async()=>root.render(<RecurringPreparationPanel tenantId="synthetic" agreementId="agreement" revision={2} locked={false} onPendingChange={pending}/>));
 expect(pending.mock.calls.at(-1)).toEqual([false]);
 await act(async()=>{const quantity=host.querySelector<HTMLInputElement>('[aria-label="Cantidad del periodo 1"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(quantity,'18');quantity.dispatchEvent(new Event('input',{bubbles:true}));});
 expect(pending.mock.calls.at(-1)).toEqual([true]);expect(button('Validar este previo').disabled).toBe(true);
});
it('opens the prepared month automatically and requires takeover before editing without sending or issuing anything',async()=>{
 respond(workspace());await mount();
 expect(fetcher).toHaveBeenCalledTimes(1);expect(fetcher.mock.calls[0][1].method).toBeUndefined();
 expect(host.textContent).toContain('Preparado automáticamente · pendiente de revisión');
 expect(host.querySelector<HTMLInputElement>('[aria-label="Cantidad del periodo 1"]')!.matches(':disabled')).toBe(true);
 respond(workspace(draft(2,'manual')));await act(async()=>button('Tomar control').click());
 expect(host.querySelector<HTMLInputElement>('[aria-label="Cantidad del periodo 1"]')!.matches(':disabled')).toBe(false);
 expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({action:'takeover',start:'2030-01-01',expectedRevision:1});
 expect(fetcher.mock.calls.every(([url])=>!String(url).includes('/stamp')&&!String(url).includes('/send'))).toBe(true);
});
it('saves only the selected period and blocks PDF validation while there are unsaved changes',async()=>{
 respond(workspace(draft(2,'manual')));await mount();
 await act(async()=>{const quantity=host.querySelector<HTMLInputElement>('[aria-label="Cantidad del periodo 1"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(quantity,'17');quantity.dispatchEvent(new Event('input',{bubbles:true}));});
 expect(button('Validar este previo').disabled).toBe(true);expect(button('Ver previo del periodo').disabled).toBe(true);
 const saved=draft(3,'manual');saved.lines[0].quantity='17';respond(workspace(saved));await act(async()=>button('Guardar ajustes de este periodo').click());
 expect(JSON.parse(fetcher.mock.calls.at(-1)![1].body)).toMatchObject({action:'save',start:'2030-01-01',expectedRevision:2,lines:[{sku:'NP EXACTO 01',quantity:'17'}]});
 expect(button('Validar este previo').disabled).toBe(false);
});
it('offers prior invoice keys for review without overwriting entered values, then saves and validates in one action',async()=>{
 const incomplete=draft(1,'manual');incomplete.lines[0].claveProdServ=null;incomplete.lines[0].claveUnidad='H87';
 const data=workspace(incomplete);data.periods[0].fiscalSuggestion={sourceFolio:'AF113',lines:[{lineId:'line-1',claveProdServ:'81112501',claveUnidad:'E48',unidad:'Servicio'}]};
 respond(data);await mount();expect(host.textContent).toContain('Faltan las claves fiscales de una partida');expect(host.textContent).toContain('factura anterior AF113');
 await act(async()=>button('Usar estas claves para revisión').click());
 const approved=draft(2,'manual','approved');approved.lines[0].claveUnidad='H87';respond(workspace(approved));
 await act(async()=>button('Guardar y validar este periodo').click());
 expect(JSON.parse(fetcher.mock.calls.at(-1)![1].body)).toMatchObject({action:'save_and_approve',expectedRevision:1,lines:[{claveProdServ:'81112501',claveUnidad:'H87'}]});
 expect(host.textContent).toContain('Continúa con «Generar prefactura»');
});
it('requires reading the persisted result after a lost response rather than repeating a mutation',async()=>{
 respond(workspace());await mount();fetcher.mockRejectedValueOnce(new TypeError('Disconnected'));await act(async()=>button('Tomar control').click());
 expect(button('Tomar control').disabled).toBe(true);respond(workspace(draft(2,'manual')));
 await act(async()=>button('Consultar resultado antes de repetir').click());expect(fetcher.mock.calls.at(-1)![1].method).toBeUndefined();
 expect(host.textContent).toContain('Control manual · pendiente de revisión');
});
