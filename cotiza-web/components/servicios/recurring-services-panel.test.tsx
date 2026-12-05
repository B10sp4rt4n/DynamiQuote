// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
vi.mock('./recurring-preparation-panel',()=>({RecurringPreparationPanel:()=>null}));
import {RecurringServicesPanel} from './recurring-services-panel';
import type {RecurringView,RecurringWorkspace} from '@/lib/domain/recurring-services';
import {reviewRecurringRenewal} from '@/lib/domain/recurring-services';
vi.mock('next/link',()=>({default:({href,children}:{href:string;children:React.ReactNode})=><a href={href}>{children}</a>}));
let root:Root,host:HTMLDivElement;const fetcher=vi.fn();
const agreement=():RecurringView=>{const view:Omit<RecurringView,'renewalReview'>={id:'11111111-1111-4111-8111-111111111111',number:'SR-0000000001',revision:2,status:'active',missing:[],periods:[],createdAt:'2030-01-01T00:00:00Z',updatedAt:'2030-01-01T00:00:00Z',terms:{title:'Servicio sintético',clientId:'synthetic-client',contractKind:'month_to_month',startsOn:'2030-01-31',endsOn:'2031-01-31',autoRenew:false,noticeDays:30,cadence:'monthly',basis:'advance',anchorDay:31,timezone:'America/Mexico_City',dueDays:10,currency:'MXN',effectiveFrom:'2030-01-31',acceptanceEvidence:'Contrato sintético',lines:[{lineId:'line-1',description:'Prueba',sku:null,quantity:'2',unitPrice:'125.2500'}]}};return {...view,renewalReview:reviewRecurringRenewal(view.terms,view.status,new Date('2031-01-01T18:00:00Z'))};};
const workspace=():RecurringWorkspace=>({agreements:[agreement()],clients:[{id:'synthetic-client',name:'Cliente sintético'}],hasMore:false,clientsTruncated:false});
const button=(name:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===name)!;
const input=(label:string)=>[...host.querySelectorAll('label')].find(l=>l.firstChild?.textContent===label)!.querySelector('input')!;
async function change(label:string,value:string){await act(async()=>{const element=input(label);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(element,value);element.dispatchEvent(new Event('input',{bubbles:true}));});}
beforeEach(()=>{window.history.replaceState(null,'','/servicios-recurrentes');vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',fetcher);fetcher.mockReset();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();vi.useRealTimers();});
async function open(){await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={workspace()}/>));await act(async()=>button('Abrir acuerdo').click());}
it('takes an incomplete saved agreement to its missing field rather than an unusable calendar',async()=>{
 const view=agreement();view.status='draft';view.terms={...view.terms,basis:null,anchorDay:null,dueDays:null};view.missing=['Adelantado o vencido','Día ancla','Días de pago'];
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={{...workspace(),agreements:[view]}}/>));
 await act(async()=>button('Facturar periodos').click());
 expect(window.location.hash).toBe('#detalle-acuerdo');expect(host.textContent).toContain('Completa estos 3 datos');
 expect(button('Registrar y continuar a factura')).toBeUndefined();expect(host.querySelector('#facturacion-periodos')).toBeNull();
 await act(async()=>button('Indica si se factura al inicio o al terminar el periodo').click());
 expect(document.activeElement).toBe(host.querySelector('[aria-label="Cuándo se factura el periodo"]'));
 expect(button('Ver qué falta para activar').disabled).toBe(false);await act(async()=>button('Ver qué falta para activar').click());expect(document.activeElement).toBe(host.querySelector('[aria-label="Siguiente paso para facturar"]'));expect(fetcher).not.toHaveBeenCalled();
});
it('explains inconsistent saved dates before activation instead of waiting for a server rejection',async()=>{
 const view=agreement();view.status='draft';view.terms={...view.terms,effectiveFrom:'2030-02-28'};
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={{...workspace(),agreements:[view]}}/>));await act(async()=>button('Abrir acuerdo').click());
 expect(host.textContent).toContain('Las condiciones empiezan después del primer periodo');await act(async()=>button('Ir al primer dato pendiente').click());
 expect(document.activeElement).toBe(input('Condiciones vigentes desde'));expect(fetcher).not.toHaveBeenCalled();
});
it('updates missing data live and explains contradictory dates with links to the fields',async()=>{
 const view=agreement();view.status='draft';view.terms={...view.terms,startsOn:null,endsOn:'2031-01-01',anchorDay:1,dueDays:null,effectiveFrom:'2030-01-01',trackingStartsOn:'2030-01-01',commercialOrigin:{kind:'existing_service',serviceReference:'HISTORICO',originalSaleReference:''},serviceHistory:{startedBefore:'2024-01-01',evidence:'Servicio anterior a 2024'}};view.missing=['Días de pago'];
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={{...workspace(),agreements:[view]}}/>));await act(async()=>button('Abrir acuerdo').click());
 expect(input('Último día del contrato').value).toBe('2030-12-31');
 await change('Inicio del contrato','2024-01-01');await change('Último día del contrato','2030-12-15');
 expect(host.textContent).toContain('El inicio del contrato es el 01/01/2024, pero registraste que el servicio comenzó antes del 01/01/2024');
 expect(host.textContent).toContain('El último día del contrato debe completar un periodo');
 await act(async()=>button('Revisar «servicio iniciado antes de»').click());expect(document.activeElement).toBe(input('Servicio iniciado antes de'));
 await act(async()=>button('Ver qué falta para activar').click());expect(fetcher).not.toHaveBeenCalled();
 await act(async()=>button('Guardar borrador').click());expect(fetcher).not.toHaveBeenCalled();expect(host.textContent).toContain('Si no conoces el día exacto');
 await change('Inicio del contrato','');await change('Último día del contrato','2030-12-31');await change('Plazo de pago en días','0');
 expect(host.textContent).not.toContain('pero registraste que el servicio comenzó antes');expect(host.textContent).not.toContain('El último día del contrato debe completar');expect(host.querySelector('[role="alert"]')).toBeNull();
 expect(host.textContent).not.toContain('Para activar falta:');expect(host.textContent).toContain('Los datos necesarios están completos.');
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:{...view,status:'active',revision:3}})});
 await act(async()=>button('Guardar y activar').click());
 expect(JSON.parse(fetcher.mock.calls[0][1].body).terms).toMatchObject({startsOn:null,endsOn:'2031-01-01',dueDays:0});
});
it('converts the displayed last day to the stored first day without service, including leap day',async()=>{
 const view=agreement();view.status='draft';view.terms={...view.terms,endsOn:'2031-01-31'};
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={{...workspace(),agreements:[view]}}/>));await act(async()=>button('Abrir acuerdo').click());
 expect(input('Último día del contrato').value).toBe('2031-01-30');await change('Último día del contrato','2032-02-29');
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:view})});await act(async()=>button('Guardar borrador').click());
 expect(JSON.parse(fetcher.mock.calls[0][1].body).terms.endsOn).toBe('2032-03-01');
});
it('registers only one period by default and opens its invoice preparation without issuing a document',async()=>{
 await open();expect(input('Número de periodos').value).toBe('1');
 const view=agreement();view.periods=[{start:'2030-01-31',end:'2030-02-28',prepareOn:'2030-01-31',dueOn:'2030-02-10',termsRevision:2,state:'planned'}];
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:view})});
 await act(async()=>button('Registrar y continuar a factura').click());
 expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({action:'generate',from:'2030-01-31',count:1});
 expect(window.location.hash).toBe('#facturacion-periodos');expect(document.activeElement).toBe(host.querySelector('#facturacion-periodos'));
 expect(host.textContent).toContain('Meses a facturar');expect(host.querySelector('[aria-label="Preparar factura de enero de 2030"]')).not.toBeNull();expect(fetcher).toHaveBeenCalledTimes(1);
});
it('saves draft edits and activates with one request without asking for another history note',async()=>{
 const view=agreement();view.status='draft';view.terms={...view.terms,effectiveFrom:'2029-01-01',endsOn:null};
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={{...workspace(),agreements:[view]}}/>));await act(async()=>button('Abrir acuerdo').click());
 expect(host.textContent).not.toContain('Nota para el historial');
 await change('Nombre del servicio','Servicio mensual confirmado');
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:{...view,status:'active',revision:3,terms:{...view.terms,title:'Servicio mensual confirmado'}}})});
 await act(async()=>button('Guardar y activar').click());
 expect(fetcher).toHaveBeenCalledTimes(1);expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({action:'activate',expectedRevision:2,terms:{title:'Servicio mensual confirmado',effectiveFrom:'2029-01-01'}});
 expect(JSON.parse(fetcher.mock.calls[0][1].body).evidence).toBeUndefined();expect(window.location.hash).toBe('#meses-facturar');expect(host.textContent).toContain('Acuerdo activo');
});
it('opens period invoicing directly from the agreement card without creating or issuing a document',async()=>{
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={workspace()}/>));
 await act(async()=>button('Facturar periodos').click());
 expect(window.location.hash).toBe('#facturacion-periodos');
 expect(new URL(window.location.href).searchParams.get('agreementId')).toBe(agreement().id);
 expect(document.activeElement).toBe(host.querySelector('#facturacion-periodos'));
 expect(fetcher).not.toHaveBeenCalled();
});
it('incorporates an existing service as a draft with optional sale provenance and no inferred commercial terms',async()=>{
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={workspace()}/>));
 await act(async()=>button('Incorporar servicio existente').click());
 expect((host.querySelector('select[aria-label="Origen comercial"]') as HTMLSelectElement).value).toBe('existing_service');
 expect(input('Inicio del contrato').value).toBe('');
 expect(input('Referencia de la venta original').value).toBe('');
 await change('Nombre del servicio','Servicio mensual existente');await change('Referencia estable del servicio','CLIENTE-SERVICIO-001');
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:agreement()})});
 await act(async()=>button('Guardar borrador').click());
 expect(fetcher).toHaveBeenCalledTimes(1);
 expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({action:'create',terms:{commercialOrigin:{kind:'existing_service',serviceReference:'CLIENTE-SERVICIO-001',originalSaleReference:''},contractKind:null,startsOn:null,dueDays:null}});
 expect(fetcher.mock.calls[0][0]).toBe('/api/recurring-services');
 expect(host.textContent).toContain('Todos los periodos pertenecen a SR-0000000001');
});
it('shows the saved service identity and keeps provenance fixed on active agreements',async()=>{
 const view=agreement();view.terms.commercialOrigin={kind:'existing_service',serviceReference:'SERVICIO-001',originalSaleReference:''};
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={{...workspace(),agreements:[view]}}/>));
 expect(host.textContent).toContain('Servicio existente · SERVICIO-001');
 await act(async()=>button('Abrir acuerdo').click());
 expect(input('Referencia estable del servicio').closest('fieldset')!.disabled).toBe(true);
 expect(button('Registrar y continuar a factura').disabled).toBe(false);expect(fetcher).not.toHaveBeenCalled();
});
it('saves a historical bound and the tracking cutoff with the exact start left empty',async()=>{
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={workspace()}/>));
 await act(async()=>button('Incorporar servicio existente').click());
 await change('Nombre del servicio','Servicio histórico');await change('Referencia estable del servicio','HISTORY');
 await change('Inicio del seguimiento en Cotiza','2026-12-01');await change('Servicio iniciado antes de','2024-01-01');
 await act(async()=>{const area=[...host.querySelectorAll('label')].find(l=>l.firstChild?.textContent==='Evidencia del antecedente histórico')!.querySelector('textarea')!;Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(area,'El usuario confirma inicio anterior a 2024');area.dispatchEvent(new Event('input',{bubbles:true}));});
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:agreement()})});await act(async()=>button('Guardar borrador').click());
 expect(JSON.parse(fetcher.mock.calls[0][1].body).terms).toMatchObject({startsOn:null,trackingStartsOn:'2026-12-01',serviceHistory:{startedBefore:'2024-01-01',evidence:'El usuario confirma inicio anterior a 2024'}});
});
it('clears the prior customer service identity and historical assertions when a draft changes client',async()=>{
 const view=agreement();view.status='draft';view.terms={...view.terms,commercialOrigin:{kind:'existing_service',serviceReference:'SERVICE-A',originalSaleReference:'SALE-A'},trackingStartsOn:'2030-01-31',serviceHistory:{startedBefore:'2024-01-01',evidence:'Antecedente del cliente original'}};
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={{...workspace(),agreements:[view],clients:[...workspace().clients,{id:'other-client',name:'Segundo cliente'}]}}/>));
 await act(async()=>button('Abrir acuerdo').click());
 await act(async()=>button('▾').click());await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(option=>option.textContent==='Segundo cliente')!.click());
 expect(input('Referencia estable del servicio').value).toBe('');expect(input('Inicio del seguimiento en Cotiza').value).toBe('');expect(input('Servicio iniciado antes de').value).toBe('');
 expect(view.terms.serviceHistory?.evidence).toBe('Antecedente del cliente original');expect(fetcher).not.toHaveBeenCalled();
});
it('uses server-loaded data and prevents planning over unsaved terms',async()=>{await open();expect(fetcher).not.toHaveBeenCalled();expect(button('Registrar y continuar a factura').disabled).toBe(false);await change('Nombre del servicio','Revisión sin guardar');expect(button('Registrar y continuar a factura').disabled).toBe(true);expect(host.textContent).toContain('Guarda los cambios');expect(input('Precio unitario').value).toBe('125.2500');});
it('focuses the account picker from the guide and saves the chosen account identifier',async()=>{
 const view=agreement();view.status='draft';view.terms={...view.terms,clientId:null};
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={{...workspace(),agreements:[view],clients:[...workspace().clients,{id:'other-client',name:'Segundo cliente'}]}}/>));
 await act(async()=>button('Abrir acuerdo').click());await act(async()=>button('Selecciona la cuenta').click());
 const account=host.querySelector<HTMLInputElement>('[role="combobox"]')!;expect(document.activeElement).toBe(account);
 await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(option=>option.textContent==='Segundo cliente')!.click());
 expect(account.value).toBe('Segundo cliente');expect(host.querySelector('[role="listbox"]')).toBeNull();expect(fetcher).not.toHaveBeenCalled();
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:{...view,revision:3,terms:{...view.terms,clientId:'other-client'}}})});
 await act(async()=>button('Guardar borrador').click());expect(JSON.parse(fetcher.mock.calls[0][1].body).terms.clientId).toBe('other-client');
 expect(host.querySelector<HTMLInputElement>('[role="combobox"]')?.value).toBe('Segundo cliente');expect(host.querySelector('[role="listbox"]')).toBeNull();
});
it('keeps receipts and notices optional for legacy agreements without changing their saved terms',async()=>{
 await open();
 expect([...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(c=>c.checked)).toEqual([false,false,false]);
 expect(button('Registrar y continuar a factura').disabled).toBe(false);
 expect(host.textContent).toContain('El recibo es opcional');expect(fetcher).not.toHaveBeenCalled();
});
it('saves invoice-only delivery to the explicitly assigned client administrator with commercial notes',async()=>{
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={workspace()}/>));
 await change('Nombre del servicio','Mensual sólo factura');
 await act(async()=>button('▾').click());await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(option=>option.textContent==='Cliente sintético')!.click());
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({contacts:[{id:'billing-contact',name:'Administradora del cliente',email:'admin@example.test'}]})});
 await act(async()=>button('Usar sólo factura para el administrador').click());
 expect([...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(c=>c.checked)).toEqual([true,false,false]);
 expect(fetcher.mock.calls[0][0]).toContain('contactsFor=synthetic-client');
 await act(async()=>{const contact=host.querySelector('select[aria-label="Administrador destinatario"]') as HTMLSelectElement;contact.value='billing-contact';contact.dispatchEvent(new Event('change',{bubbles:true}));});
 await act(async()=>button('Agregar aviso sobre cambios de precio').click());
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:agreement()})});
 await act(async()=>button('Guardar borrador').click());
 const submitted=JSON.parse(fetcher.mock.calls[1][1].body);
 expect(submitted).toMatchObject({action:'create',terms:{clientId:'synthetic-client',documents:{invoice:true,collectionNotice:false,paymentReceipt:false,delivery:'assigned_contact',recipientContactId:'billing-contact'}}});
 expect(submitted.terms.commercialNotes).toContain('Los precios están sujetos a cambios');
 expect(fetcher).toHaveBeenCalledTimes(2);
});
it('blocks writes after an uncertain result and recovers the committed state',async()=>{await open();fetcher.mockRejectedValueOnce(new TypeError('Network interrupted'));await act(async()=>button('Registrar y continuar a factura').click());expect(button('Registrar y continuar a factura').disabled).toBe(true);expect(button('Nuevo acuerdo').disabled).toBe(true);fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:{...agreement(),status:'paused',revision:3}})});await act(async()=>button('Consultar resultado antes de continuar').click());expect(host.textContent).toContain('SR-0000000001 · Pausado');expect(button('Registrar y continuar a factura').disabled).toBe(true);expect(button('Nuevo acuerdo').disabled).toBe(false);expect(fetcher.mock.calls[0][0]).toBe('/api/recurring-services');expect(JSON.parse(fetcher.mock.calls[0][1].body).action).toBe('generate');expect(fetcher.mock.calls[1][1].headers['X-Tenant-Context']).toBe('synthetic');});
it('clears displayed customer terms after access is revoked',async()=>{await open();fetcher.mockResolvedValueOnce({ok:false,status:404,json:async()=>({error:'Piloto no disponible'})});await act(async()=>button('Registrar y continuar a factura').click());expect(input('Nombre del servicio').value).toBe('');expect(button('Guardar borrador').disabled).toBe(true);expect(host.textContent).not.toContain('Cliente sintético');});
it('shows saved contractual renewal dates and the existing customer route without a write',async()=>{await open();expect(host.textContent).toContain('Renovación · próximos 30 días');expect(host.textContent).toContain('Último día del contrato: 30/01/2031');expect(host.textContent).toContain('Preaviso: 01/01/2031');expect(host.textContent).toContain('America/Mexico_City');expect(host.querySelector('a[href="/clientes/synthetic-client"]')?.textContent).toBe('Ver ficha del cliente');expect(fetcher).not.toHaveBeenCalled();await change('Último día del contrato','2035-01-30');expect(host.textContent).toContain('Último día del contrato: 30/01/2031');});
it('keeps expired contracts visible and does not claim automatic extension',async()=>{const view=agreement();view.terms={...view.terms,autoRenew:true};view.renewalReview=reviewRecurringRenewal(view.terms,view.status,new Date('2031-02-01T18:00:00Z'));await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={{...workspace(),agreements:[view]}}/>));expect(host.textContent).toContain('Vigencia contractual cumplida · revisar continuidad');expect(host.textContent).toContain('Renovación automática pactada; confirmar continuidad y condiciones.');expect(button('Abrir acuerdo')).toBeTruthy();expect(fetcher).not.toHaveBeenCalled();});
it('submits the annual contract and invoice frequency as explicit independent choices',async()=>{
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={workspace()}/>));
 await act(async()=>button('Nuevo acuerdo').click());
 const select=host.querySelector('select[aria-label="Plazo contractual"]') as HTMLSelectElement;
 expect([...select.options].map(o=>o.text)).toEqual(['Pendiente de seleccionar','Mes a mes, sin plazo mínimo','Plazo fijo']);
 await act(async()=>{select.value='fixed_term';select.dispatchEvent(new Event('change',{bubbles:true}));});
 const cadence=host.querySelector('select[aria-label="Frecuencia de facturación"]') as HTMLSelectElement;
 expect(cadence.value).toBe('');
 await act(async()=>{cadence.value='annual';cadence.dispatchEvent(new Event('change',{bubbles:true}));});
 await change('Nombre del servicio','Anual sintético');
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:agreement()})});
 await act(async()=>button('Guardar borrador').click());
 expect(JSON.parse(fetcher.mock.calls[0][1].body).terms).toMatchObject({contractKind:'fixed_term',cadence:'annual'});
 expect(host.textContent).toContain('Anual facturado mensualmente: previsto');
});
it('saves monthly invoicing without inventing a minimum term or renewal clause',async()=>{
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={workspace()}/>));
 await change('Nombre del servicio','Mensual, plazo por confirmar');
 const cadence=host.querySelector('select[aria-label="Frecuencia de facturación"]') as HTMLSelectElement;
 await act(async()=>{cadence.value='monthly';cadence.dispatchEvent(new Event('change',{bubbles:true}));});
 expect((host.querySelector('select[aria-label="Plazo contractual"]') as HTMLSelectElement).value).toBe('');
 const saved=agreement();saved.status='draft';saved.terms={...saved.terms,contractKind:null,autoRenew:null,noticeDays:null};
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:saved})});await act(async()=>button('Guardar borrador').click());
 expect(JSON.parse(fetcher.mock.calls[0][1].body).terms).toMatchObject({cadence:'monthly',contractKind:null,autoRenew:null,noticeDays:null});
 expect(input('Preaviso en días (opcional)').value).toBe('');
 expect(host.textContent).toContain('Completa sólo si existe un plazo pactado; puedes dejarlo vacío.');
 expect(host.textContent).toContain('Plazo contractual pendiente · Facturación mensual');
});
it('does not infer invoice frequency from a month-to-month term and keeps active schedules locked',async()=>{
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={workspace()}/>));
 const contract=host.querySelector('select[aria-label="Plazo contractual"]') as HTMLSelectElement;
 await act(async()=>{contract.value='month_to_month';contract.dispatchEvent(new Event('change',{bubbles:true}));});
 expect((host.querySelector('select[aria-label="Frecuencia de facturación"]') as HTMLSelectElement).value).toBe('');
 await act(async()=>button('Abrir acuerdo').click());
 expect((host.querySelector('select[aria-label="Plazo contractual"]') as HTMLSelectElement).disabled).toBe(true);
 expect((host.querySelector('select[aria-label="Frecuencia de facturación"]') as HTMLSelectElement).disabled).toBe(true);
 expect(button('Registrar y continuar a factura').disabled).toBe(false);expect(fetcher).not.toHaveBeenCalled();
});
it('resumes annual planning with today in the agreement zone and explains unchanged coverage',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2030-06-15T18:00:00Z'));
 const view=agreement();view.status='paused';view.terms={...view.terms,contractKind:'fixed_term',cadence:'annual'};
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={{...workspace(),agreements:[view]}}/>));
 await act(async()=>button('Abrir acuerdo').click());
 expect(input('Fecha de reanudación anual').value).toBe('2030-06-15');
 expect(input('Fecha de reanudación anual').readOnly).toBe(true);
 expect(host.textContent).toContain('no extiende el contrato');
 await change('Nota para el historial','Reanudación anual acordada');
 fetcher.mockResolvedValueOnce({ok:true,json:async()=>({agreement:{...view,status:'active',revision:3}})});
 await act(async()=>button('Reanudar vigencia anual').click());
 expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({action:'resume',resumeOn:'2030-06-15',expectedRevision:2});
});


it('opens the selected agreement in view with keyboard focus and a reloadable link',async()=>{
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={workspace()}/>));
 const heading=host.querySelector('#detalle-acuerdo') as HTMLHeadingElement;
 const scroll=vi.fn();heading.scrollIntoView=scroll;
 await act(async()=>button('Abrir acuerdo').click());
 expect(document.activeElement).toBe(heading);expect(scroll).toHaveBeenCalledWith({block:'start',behavior:'instant'});
 expect(heading.textContent).toContain('Servicio sintético');
 expect(new URL(window.location.href).searchParams.get('agreementId')).toBe(agreement().id);
 expect(window.location.hash).toBe('#detalle-acuerdo');
 expect(host.querySelector('a[href="/servicios-recurrentes?agreementId='+agreement().id+'#detalle-acuerdo"]')?.textContent).toBe('Enlace de este acuerdo');
 await act(async()=>button('Nuevo acuerdo').click());
 expect(new URL(window.location.href).searchParams.has('agreementId')).toBe(false);
 expect(heading.textContent).toBe('Alta de acuerdo');expect(document.activeElement).toBe(heading);
 expect(fetcher).not.toHaveBeenCalled();
});
it('shows the server-authorized linked agreement even outside the first portfolio page',async()=>{
 const view=agreement();
 await act(async()=>root.render(<RecurringServicesPanel tenantId="synthetic" initialWorkspace={{...workspace(),agreements:[]}} initialAgreement={view}/>));
 expect(host.querySelector('#detalle-acuerdo')?.textContent).toBe('SR-0000000001 · Activo · Servicio sintético');
 expect(input('Nombre del servicio').value).toBe(view.terms.title);
 expect(input('Inicio de periodo o reanudación').value).toBe('2030-01-31');
 expect(button('Registrar y continuar a factura').disabled).toBe(false);expect(fetcher).not.toHaveBeenCalled();
});
