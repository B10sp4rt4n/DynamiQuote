// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {RecurringInvoicePanel} from './recurring-invoice-panel';
import type {RecurringInvoiceView} from '@/lib/domain/recurring-invoice';
import type {InvoiceDeliveryView} from '@/lib/domain/recurring-invoice-delivery';
let root:Root,host:HTMLDivElement;const fetcher=vi.fn(),changed=vi.fn();
const invoice=(status:'draft'|'stamping'|'stamped'='draft'):RecurringInvoiceView=>({invoice:{start:'2030-01-01',end:'2030-02-01',revision:2,status,draftId:'draft-1',uuid:status==='stamped'?'saved-uuid':null,missingFields:[],readyToStamp:status==='draft',totals:{subtotal:2681,taxes:428.96,total:3109.96},exchangeRateDate:null,currency:'MXN'}});
const respond=(data:RecurringInvoiceView)=>fetcher.mockResolvedValueOnce({ok:true,json:async()=>data});
const button=(name:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===name)!;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',fetcher);fetcher.mockReset();changed.mockReset();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();});
const mount=async(approved=true)=>act(async()=>root.render(<RecurringInvoicePanel tenantId="tenant" agreementId="agreement" start="2030-01-01" preparationRevision={4} approved={approved} currency="MXN" locked={false} onChange={changed}/>));
it('shows the exact issuing action after period approval and sends only the persisted month and revisions',async()=>{
 respond({invoice:null});await mount();expect(button('Generar prefactura').disabled).toBe(false);
 respond(invoice());await act(async()=>button('Generar prefactura').click());
 expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({action:'prepare',start:'2030-01-01',preparationRevision:4,expectedRevision:0});
 expect(changed).toHaveBeenCalledOnce();expect(host.textContent).toContain('3109.96 MXN');expect(host.querySelector('a')!.href).toContain('document=pdf');
 expect(fetcher.mock.calls.some(([,init])=>init.body&&JSON.parse(init.body).action==='stamp')).toBe(false);
});
it('instructs the operator to validate the month before any invoice can be generated',async()=>{
 respond({invoice:null});await mount(false);expect(button('Generar prefactura')).toBeUndefined();expect(host.textContent).toContain('Validar este previo');
});
it('requires a separate human confirmation tied to the displayed fiscal draft',async()=>{
 respond(invoice());await mount();const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);
 await act(async()=>button('Timbrar factura').click());expect(fetcher).toHaveBeenCalledTimes(1);
 confirm.mockReturnValue(true);respond(invoice('stamped'));await act(async()=>button('Timbrar factura').click());
 expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({action:'stamp',start:'2030-01-01',expectedRevision:2,expectedDraftId:'draft-1',confirm:true});
 expect(host.textContent).toContain('saved-uuid');expect(button('Timbrar factura')).toBeUndefined();expect(host.querySelector('a[href*="document=xml"]')).not.toBeNull();
});
it('blocks another mutation after a lost response and reconciles without submitting another stamp',async()=>{
 respond(invoice());await mount();vi.spyOn(window,'confirm').mockReturnValue(true);
 fetcher.mockRejectedValueOnce(new TypeError('Lost response'));await act(async()=>button('Timbrar factura').click());
 expect(button('Timbrar factura').disabled).toBe(true);respond(invoice('stamping'));await act(async()=>button('Actualizar estado de factura').click());
 expect(button('Timbrar factura')).toBeUndefined();respond(invoice('stamped'));await act(async()=>button('Consultar resultado del timbrado').click());
 expect(JSON.parse(fetcher.mock.calls.at(-1)![1].body)).toEqual({action:'reconcile',start:'2030-01-01',expectedDraftId:'draft-1'});
});
it('withdraws only an unissued draft through a deliberate action before changing period items',async()=>{
 respond(invoice());await mount();respond({invoice:{...invoice().invoice!,status:'discarded',draftId:null}});
 await act(async()=>button('Retirar prefactura para editar el periodo').click());
 expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({action:'reopen',start:'2030-01-01',expectedRevision:2});
 expect(host.querySelector('a[href*="document=pdf"]')).toBeNull();
});
const delivery=():InvoiceDeliveryView=>({recipient:{contactId:'registered',name:'Ana Registrada',email:'admin@example.test'},cc:['operator@example.test'],confirmationKey:'a'.repeat(64),blockedReason:null,
 invoice:{uuid:'saved-uuid',number:'QA-119',currency:'MXN',total:3109.96},message:{subject:'Factura QA-119 · enero de 2030',text:'Hola, Ana Registrada.\n\nAdjuntamos la factura en PDF y XML.'},delivery:null});
it('shows the registered recipient and attachments before a separate explicit invoice email confirmation',async()=>{
 respond(invoice('stamped'));await mount();expect(fetcher).toHaveBeenCalledTimes(1);
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>delivery()});await act(async()=>button('Enviar factura al contacto').click());
 expect(fetcher.mock.calls[1][0]).toContain('/invoice/delivery?start=2030-01-01');expect(fetcher.mock.calls[1][1].method).toBeUndefined();
 expect(host.textContent).toContain('Ana Registrada · admin@example.test');expect(host.textContent).toContain('factura PDF y XML timbrado');
 expect(host.textContent).toContain('Copia para quien confirma el envío: operator@example.test');
 expect(host.querySelector('[aria-label="Vista previa del correo"]')?.textContent).toContain('Hola, Ana Registrada.');
 expect(fetcher.mock.calls.filter(([,init])=>init.method==='POST')).toHaveLength(0);
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({...delivery(),confirmationKey:'b'.repeat(64),delivery:{revision:2,status:'sent',providerId:'email-1',updatedAt:'2030-01-02T18:00:00Z',updatedBy:'operator',recipient:delivery().recipient}})});
 await act(async()=>button('Confirmar envío').click());
 expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({start:'2030-01-01',confirmationKey:'a'.repeat(64),confirm:true});
 expect(host.textContent).toContain('Envío aceptado por el proveedor de correo');expect(button('Confirmar reenvío')).toBeDefined();
});
it('does not offer delivery of a prefactura or permit another confirmation after an uncertain email response',async()=>{
 respond(invoice());await mount();expect(button('Enviar factura al contacto').disabled).toBe(true);expect(host.textContent).toContain('se habilita al timbrar');
 respond(invoice('stamped'));await act(async()=>button('Actualizar estado de factura').click());
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>delivery()});await act(async()=>button('Enviar factura al contacto').click());
 fetcher.mockRejectedValueOnce(new TypeError('Respuesta sin confirmar'));await act(async()=>button('Confirmar envío').click());
 expect(button('Confirmar envío')).toBeUndefined();expect(host.textContent).toContain('Respuesta sin confirmar');
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({...delivery(),blockedReason:'Hay un envío pendiente de confirmar.',delivery:{revision:2,status:'unknown',providerId:null,updatedAt:'2030-01-02T18:00:00Z',updatedBy:'operator',recipient:delivery().recipient}})});
 await act(async()=>button('Actualizar registro de envío').click());expect(button('Confirmar envío')).toBeUndefined();expect(host.textContent).toContain('Resultado del envío sin confirmar');
});
