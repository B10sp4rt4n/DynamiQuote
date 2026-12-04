import {describe,it,expect} from 'vitest';
import {assertSubscriptionPilot,subscriptionMode,assertActivatable,boundary,defaultRecurringDocumentPolicy,planPeriods,recurringTermsSchema,missingTerms,resumeGenerationFloor,reviewRecurringRenewal,type RecurringTerms} from './recurring-services';
export const syntheticTerms=():RecurringTerms=>({title:'Servicio sintético',clientId:'synthetic-client',contractKind:'fixed_term',startsOn:'2030-01-31',endsOn:'2031-01-31',autoRenew:false,noticeDays:30,cadence:'monthly',basis:'advance',anchorDay:31,timezone:'America/Mexico_City',dueDays:10,currency:'MXN',effectiveFrom:'2030-01-31',acceptanceEvidence:'Contrato sintético',lines:[{lineId:'line-1',description:'Servicio de prueba',sku:null,quantity:'2',unitPrice:'125.2500'}]});
describe('Recurring contract calendar',()=>{
 it('preserves the original day 31 through February',()=>{const t=syntheticTerms();expect([0,1,2].map(i=>boundary(t,i))).toEqual(['2030-01-31','2030-02-28','2030-03-31']);});
 it('uses leap-year February and quarterly/yearly anchors',()=>{const t={...syntheticTerms(),startsOn:'2032-01-31'};expect(boundary(t,1)).toBe('2032-02-29');expect(boundary({...t,cadence:'quarterly'},1)).toBe('2032-04-30');expect(boundary({...t,startsOn:'2032-02-29',cadence:'annual',anchorDay:29},1)).toBe('2033-02-28');});
 it('distinguishes coverage, preparation and expected payment',()=>{const t=syntheticTerms();expect(planPeriods(t,t.startsOn!,1)[0]).toMatchObject({start:'2030-01-31',end:'2030-02-28',prepareOn:'2030-01-31',dueOn:'2030-02-10'});expect(planPeriods({...t,basis:'arrears'},t.startsOn!,1)[0]).toMatchObject({prepareOn:'2030-02-28',dueOn:'2030-03-10'});});
 it('stops at exclusive contract end without prorating',()=>{const t=syntheticTerms();expect(planPeriods(t,'2030-12-31',4)).toHaveLength(1);expect(()=>planPeriods(t,t.endsOn!,1)).toThrow('No hay periodos');expect(()=>assertActivatable({...t,endsOn:'2030-03-15'})).toThrow('periodo completo');});
 it('keeps incomplete drafts but blocks activation',()=>{const t={...syntheticTerms(),clientId:null,unitPrice:null,lines:[]};delete (t as Record<string,unknown>).unitPrice;expect(recurringTermsSchema.safeParse(t).success).toBe(true);expect(missingTerms(t)).toContain('Cliente');expect(()=>assertActivatable(t)).toThrow('Completa');});
 it('activates without a notice period and preserves absence separately from an explicit zero',()=>{
  const t={...syntheticTerms(),noticeDays:null};
  expect(missingTerms(t)).not.toContain('Preaviso');expect(()=>assertActivatable(t)).not.toThrow();
  expect(recurringTermsSchema.parse(t).noticeDays).toBeNull();
  expect(reviewRecurringRenewal(t,'active',new Date('2031-01-01T18:00:00Z'))).toMatchObject({noticeOn:null,noticeDue:false,state:'t30'});
  expect(recurringTermsSchema.parse({...t,noticeDays:0}).noticeDays).toBe(0);
 });
 it.each([{startsOn:'2030-02-30'},{timezone:'Bad/Zone'},{lines:[{...syntheticTerms().lines[0],quantity:'0'}]},{lines:[{...syntheticTerms().lines[0],unitPrice:'1e5'}]},{lines:[{...syntheticTerms().lines[0],unitPrice:12}]}])('rejects invalid dates, zones and decimal representations %j',patch=>{expect(recurringTermsSchema.safeParse({...syntheticTerms(),...patch}).success).toBe(false);});
 it('rejects duplicate line identities, unsupported fields and invalid boundaries',()=>{const t=syntheticTerms();expect(recurringTermsSchema.safeParse({...t,lines:[...t.lines,...t.lines]}).success).toBe(false);expect(recurringTermsSchema.safeParse({...t,fiscalStatus:'paid'}).success).toBe(false);expect(()=>planPeriods(t,'2030-02-01',1)).toThrow();expect(()=>planPeriods(t,t.startsOn!,25)).toThrow();});
 it('requires initial effective date and original anchor at activation',()=>{expect(()=>assertActivatable({...syntheticTerms(),effectiveFrom:'2030-02-28'})).toThrow('primera revisión');expect(()=>assertActivatable({...syntheticTerms(),anchorDay:15})).toThrow('día ancla');});
});

describe('Subscription pilot modalities',()=>{
 it('starts tracking in December without inventing the exact start of a service documented before 2024',()=>{
  const t:RecurringTerms={...syntheticTerms(),contractKind:'month_to_month',startsOn:null,endsOn:null,anchorDay:1,effectiveFrom:'2026-12-01',trackingStartsOn:'2026-12-01',commercialOrigin:{kind:'existing_service',serviceReference:'HISTORICAL-SERVICE',originalSaleReference:''},serviceHistory:{startedBefore:'2024-01-01',evidence:'Declaración del cliente: el servicio comenzó antes de 2024'}};
  const before=structuredClone(t);assertSubscriptionPilot(t);assertActivatable(t);
  expect(recurringTermsSchema.parse(t).startsOn).toBeNull();
  expect(planPeriods(t,'2026-12-01',2).map(p=>p.start)).toEqual(['2026-12-01','2027-01-01']);
  expect(()=>planPeriods(t,'2026-11-01',1)).toThrow('límite de periodo');
  expect(reviewRecurringRenewal(t,'active',new Date('2026-11-15T18:00:00Z')).state).toBe('open_ended');
  expect(t).toEqual(before);
  expect(()=>assertActivatable({...t,effectiveFrom:'2024-01-01'})).toThrow('primera revisión');
  expect(()=>assertActivatable({...t,trackingStartsOn:'2023-01-01',effectiveFrom:'2023-01-01'})).toThrow('ya existía');
 });
 it('keeps historical intake explicit and refuses contradictory dates or an annual incorporation cutoff',()=>{
  const t:RecurringTerms={...syntheticTerms(),startsOn:null,endsOn:null,commercialOrigin:{kind:'existing_service',serviceReference:'HISTORY',originalSaleReference:''},trackingStartsOn:'2030-01-31',serviceHistory:{startedBefore:'2024-01-01',evidence:'Declaración histórica'}};
  expect(recurringTermsSchema.safeParse({...t,startsOn:'2024-01-01'}).success).toBe(false);
  expect(recurringTermsSchema.safeParse({...t,commercialOrigin:{...t.commercialOrigin!,kind:'accepted_sale'}}).success).toBe(false);
  expect(()=>assertSubscriptionPilot({...t,contractKind:'fixed_term',cadence:'annual'})).toThrow('corte de incorporación');
  expect(missingTerms({...t,serviceHistory:{startedBefore:null,evidence:''}})).toContain('Inicio');
  expect(missingTerms({...t,serviceHistory:{startedBefore:'2024-01-01',evidence:''}})).toContain('Evidencia del antecedente histórico');
  expect(recurringTermsSchema.parse(syntheticTerms())).not.toHaveProperty('trackingStartsOn');
 });
 it('incorporates an existing service without requiring a fictional original sale and preserves legacy snapshots',()=>{
  const t={...syntheticTerms(),commercialOrigin:{kind:'existing_service' as const,serviceReference:'  servicio   fradma  ',originalSaleReference:''}};
  const parsed=recurringTermsSchema.parse(t);
  expect(parsed.commercialOrigin?.serviceReference).toBe('SERVICIO FRADMA');
  expect(()=>assertActivatable(parsed)).not.toThrow();
  expect(missingTerms({...parsed,commercialOrigin:{...parsed.commercialOrigin!,serviceReference:''}})).toContain('Referencia estable del servicio');
  expect(missingTerms({...parsed,commercialOrigin:{...parsed.commercialOrigin!,kind:'accepted_sale'}})).toContain('Referencia de la venta aceptada');
  expect(recurringTermsSchema.parse(syntheticTerms())).not.toHaveProperty('commercialOrigin');
 });
 it('preserves legacy intake contents without adding document or note defaults',()=>{
  const t=syntheticTerms();expect(recurringTermsSchema.parse(t)).toEqual(t);
  expect(defaultRecurringDocumentPolicy()).toEqual({invoice:false,collectionNotice:false,paymentReceipt:false,delivery:'manual',recipientContactId:null});
 });
 it('allows monthly invoicing without a notice or receipt and requires the chosen administrator only for assigned delivery',()=>{
  const t={...syntheticTerms(),contractKind:'month_to_month' as const,documents:{...defaultRecurringDocumentPolicy(),invoice:true}};
  expect(()=>assertActivatable(t)).not.toThrow();
  expect(missingTerms({...t,documents:{...t.documents,delivery:'assigned_contact'}})).toContain('Administrador destinatario');
  expect(missingTerms({...t,documents:{...t.documents,delivery:'assigned_contact',recipientContactId:'primary'}})).not.toContain('Administrador destinatario');
  expect(()=>assertActivatable({...t,documents:{...t.documents,paymentReceipt:true}})).not.toThrow();
 });
 it('validates optional notes and never accepts an automatic emission instruction as a document preference',()=>{
  expect(recurringTermsSchema.safeParse({...syntheticTerms(),commercialNotes:'Ajustes con preaviso',documents:defaultRecurringDocumentPolicy()}).success).toBe(true);
  expect(recurringTermsSchema.safeParse({...syntheticTerms(),commercialNotes:'x'.repeat(4001)}).success).toBe(false);
  expect(recurringTermsSchema.safeParse({...syntheticTerms(),documents:{...defaultRecurringDocumentPolicy(),autoSend:true}}).success).toBe(false);
  expect(recurringTermsSchema.safeParse({...syntheticTerms(),clientId:null,documents:{...defaultRecurringDocumentPolicy(),recipientContactId:'primary'}}).success).toBe(false);
 });
 it('resumes annual planning today in the same coverage and rejects future or expired resumption',()=>{
  const t={...syntheticTerms(),cadence:'annual' as const};
  expect(resumeGenerationFloor(t,'2030-06-15','2030-06-15')).toBe(t.startsOn);
  expect(()=>resumeGenerationFloor(t,'2030-06-16','2030-06-15')).toThrow('fecha de hoy');
  expect(()=>resumeGenerationFloor(t,'2031-01-31','2031-01-31')).toThrow('vigencia');
  expect(()=>resumeGenerationFloor(t,'2030-01-30','2030-01-30')).toThrow('vigencia');
 });
 it('keeps monthly resumption at a current or future complete period boundary',()=>{
  const t={...syntheticTerms(),contractKind:'month_to_month' as const};
  expect(resumeGenerationFloor(t,'2030-03-31','2030-03-15')).toBe('2030-03-31');
  expect(()=>resumeGenerationFloor(t,'2030-03-15','2030-03-15')).toThrow('límite');
  expect(()=>resumeGenerationFloor(t,'2030-02-28','2030-03-15')).toThrow('límite');
 });
 it('supports monthly renewable and one annual period without implicitly renewing',()=>{
  const monthly={...syntheticTerms(),contractKind:'month_to_month' as const,endsOn:null};
  expect(()=>assertSubscriptionPilot(monthly)).not.toThrow();
  expect(subscriptionMode(monthly)).toBe('monthly');
  const annual={...syntheticTerms(),cadence:'annual' as const};
  assertSubscriptionPilot(annual);assertActivatable(annual);
  expect(planPeriods(annual,annual.startsOn!,12)).toHaveLength(1);
  expect(()=>planPeriods(annual,annual.endsOn!,1)).toThrow('No hay periodos');
 });
 it('rejects annual billed monthly, quarterly and multi-year annual terms',()=>{
  expect(()=>assertSubscriptionPilot(syntheticTerms())).toThrow('previsto para después');
  expect(()=>assertSubscriptionPilot({...syntheticTerms(),cadence:'quarterly'})).toThrow();
  expect(()=>assertSubscriptionPilot({...syntheticTerms(),cadence:'annual',endsOn:'2032-01-31'})).toThrow('doce meses');
 });
 it('keeps incomplete drafts and annual leap-day boundaries',()=>{
  expect(()=>assertSubscriptionPilot({...syntheticTerms(),contractKind:null,cadence:null})).not.toThrow();
  expect(()=>assertSubscriptionPilot({...syntheticTerms(),cadence:'annual',startsOn:'2032-02-29',anchorDay:29,endsOn:'2033-02-28'})).not.toThrow();
 });
});

