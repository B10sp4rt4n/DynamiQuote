// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {RecurringBillingPanel} from './recurring-billing-panel';
import type {RecurringBillingWorkspace} from '@/lib/domain/recurring-billing';
vi.mock('next/link',()=>({default:({href,children}:{href:string;children:React.ReactNode})=><a href={href}>{children}</a>}));
let root:Root,host:HTMLDivElement;const fetcher=vi.fn();
const uuid='11111111-2222-4333-8444-555555555555',id='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const workspace=():RecurringBillingWorkspace=>({periods:[{start:'2030-01-01',end:'2030-02-01',prepareOn:'2030-01-01',termsRevision:1,subtotal:'100.00',currency:'MXN',invoice:null},{start:'2030-02-01',end:'2030-03-01',prepareOn:'2030-02-01',termsRevision:1,subtotal:'100.00',currency:'MXN',invoice:null}],totalPeriods:2,totalLinked:0,nextUnlinkedStart:'2030-01-01',candidates:[{proposalId:'proposal-one',uuid,number:'A-1',issuedAt:'2030-02-03T10:00:00',subtotal:'100.00',currency:'MXN'}],candidatesTruncated:false});
const linked=()=>{const data=workspace();data.totalLinked=1;data.nextUnlinkedStart='2030-02-01';data.periods[0].invoice={id,uuid,proposalId:'proposal-one',number:'A-1',issuedAt:'2030-02-03T10:00:00',subtotal:'100.00',currency:'MXN',linkedAt:'2030-02-04T12:00:00Z',replacesId:null,fiscalState:'unverified',checkedAt:null,satCheckedAt:null,replacementUuid:null,historyCount:1};return data;};
const button=(name:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===name)!;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',fetcher);fetcher.mockReset();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
const mount=async()=>act(async()=>root.render(<RecurringBillingPanel tenantId="synthetic" agreementId={id} revision={2} locked={false}/>));
const respond=(data:RecurringBillingWorkspace)=>fetcher.mockResolvedValueOnce({ok:true,json:async()=>data});
async function choose(){await act(async()=>button('Elegir factura para 01/01/2030').click());await act(async()=>{const select=host.querySelector<HTMLSelectElement>('select[aria-label="Factura existente del cliente"]')!;select.value='proposal-one';select.dispatchEvent(new Event('change',{bubbles:true}));const text=host.querySelector('textarea')!;Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(text,'Cobertura enero confirmada');text.dispatchEvent(new Event('input',{bubbles:true}));});}
it('links the chosen coverage rather than deriving it from invoice issue date and keeps the next month pending',async()=>{
 await mount();expect(fetcher).not.toHaveBeenCalled();respond(workspace());await act(async()=>button('Ver facturación por periodo').click());await choose();respond(linked());await act(async()=>button('Guardar vínculo de factura').click());
 expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({action:'link',start:'2030-01-01',end:'2030-02-01',proposalId:'proposal-one',expectedUuid:uuid,replacesId:null});
 expect(host.textContent).toContain('Primer periodo sin factura vinculada: 01/02/2030');expect(host.textContent).toContain('vigencia por verificar');expect(host.querySelector('a')?.getAttribute('href')).toBe('/propuestas?proposalId=proposal-one');
});
it('blocks repeat writes after an uncertain response and recovers by reading the persisted link',async()=>{
 await mount();respond(workspace());await act(async()=>button('Ver facturación por periodo').click());await choose();fetcher.mockRejectedValueOnce(new TypeError('Disconnected'));await act(async()=>button('Guardar vínculo de factura').click());expect(button('Guardar vínculo de factura').matches(':disabled')).toBe(true);
 respond(linked());await act(async()=>button('Consultar resultado antes de repetir').click());expect(host.textContent).toContain(uuid);expect(fetcher.mock.calls.at(-1)![1].method).toBeUndefined();
});
it('allows a replacement selection only after a saved cancellation observation',async()=>{
 await mount();respond(linked());await act(async()=>button('Ver facturación por periodo').click());expect(button('Elegir factura para 01/01/2030')).toBeUndefined();
 const cancelled=linked();cancelled.periods[0].invoice!.fiscalState='cancelled';respond(cancelled);await act(async()=>button('Revisar vigencia').click());expect(button('Elegir factura para 01/01/2030')).toBeTruthy();expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({action:'refresh',linkId:id});
});
it('opens a read-only preview only after period and proposed VAT are selected',async()=>{
 vi.stubGlobal('URL',{createObjectURL:vi.fn().mockReturnValue('blob:synthetic-preview'),revokeObjectURL:vi.fn()});
 await mount();respond(workspace());await act(async()=>button('Ver facturación por periodo').click());
 expect(button('Preparar previo PDF').disabled).toBe(true);
 await act(async()=>{for(const [label,value] of [['Periodo del previo','2030-01-01'],['IVA propuesto para el previo','0.16']]){
  const select=host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
 }});
 fetcher.mockResolvedValueOnce({ok:true,headers:new Headers({'content-type':'application/pdf'}),blob:async()=>new Blob(['%PDF-1.7'],{type:'application/pdf'})});
 await act(async()=>button('Preparar previo PDF').click());
 expect(fetcher.mock.calls.at(-1)![0]).toContain('/preview?start=2030-01-01&vatRate=0.16');
 expect(fetcher.mock.calls.every(call=>!call[1].method||call[1].method==='GET')).toBe(true);
 expect(host.querySelector('a[href="blob:synthetic-preview"]')?.textContent).toContain('Abrir previo PDF');
 expect(host.textContent).toContain('sin timbrar y sin enviar');
});
