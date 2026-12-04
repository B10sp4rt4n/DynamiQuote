import {expect,it,vi} from 'vitest';
import {renderToBuffer} from '@react-pdf/renderer';
import {extractText} from 'unpdf';
vi.mock('server-only',()=>({}));
import {recurringPreviewDocument} from './recurring-preview';
import {CfdiDocument} from './cfdi-document';
import type {RecurringPreview} from '@/lib/db/recurring-preview';
const data:RecurringPreview={number:'SR-0000000001',start:'2030-12-01',end:'2031-01-01',issuer:{name:'Emisor sintético',rfc:'AAA010101AAA',regime:'601',zip:'01000'},
 client:{name:'Cliente de prueba',rfc:null,regime:null,zip:null,use:null},recipient:{name:'Administradora',email:'admin@example.test'},
 terms:{title:'Servicio de prueba',clientId:'synthetic',contractKind:'month_to_month',startsOn:'2030-12-01',endsOn:null,autoRenew:true,noticeDays:2,cadence:'monthly',basis:'advance',anchorDay:1,timezone:'America/Mexico_City',dueDays:0,currency:'MXN',effectiveFrom:'2030-12-01',acceptanceEvidence:'Referencia sintética',commercialNotes:'Los precios están sujetos a cambios.',
 lines:[{lineId:'a',sku:null,description:'Servicio de prueba',quantity:'2',unitPrice:'125.2500'}]}};
it('renders a brief preview without leaking internal agreement notes or inventing fiscal identity',async()=>{
 const props=recurringPreviewDocument(data,'0.16',new Date('2030-12-03T18:00:00Z'));
 expect(props.cfdi).toMatchObject({subTotal:250.5,totalImpuestosTrasladados:40.08,total:290.58,timbre:{uuid:''},metodoPago:null});
 const buffer=await renderToBuffer(CfdiDocument(props));
 const {text,totalPages}=await extractText(new Uint8Array(buffer),{mergePages:true});
 expect(totalPages).toBe(1);
 const result=String(text);
 for(const value of ['PREVIO / POR VALIDAR','2030-12-31','Pendiente de completar','$290.58'])expect(result).toContain(value);
 for(const value of ['admin@example.test','Preaviso','sujetos a cambios','Sin timbrar y sin enviar','Contrato sintético'])expect(result).not.toContain(value);
 expect(data.terms.commercialNotes).toBe('Los precios están sujetos a cambios.');
 expect(result).not.toContain('Folio fiscal (UUID)');
 expect(result).not.toContain('Sello digital del SAT');
});
it('uses the referenced concepts and a single monthly observation while retaining the period prices',async()=>{
 const referenced:RecurringPreview={...data,reference:{schemaVersion:1,termsRevision:1,issuerRfc:data.issuer.rfc!,clientId:'synthetic',
  client:{name:'Receptor de referencia',rfc:'BBB010101BBB',regime:'601',zip:'01000',use:'G03'},
  lines:[{lineId:'a',sku:'LIC-MENS',description:'Licencia mensual',claveProdServ:'81112501',claveUnidad:'E48',objetoImp:'02'}],
  observationPrefix:'Servicio de prueba',source:{system:'CFDI sintético',uuid:'11111111-1111-4111-8111-111111111111',folio:'TEST-1',previousClaveProdServ:'81111801',evidence:'Corrección autorizada para el previo'}}};
 const props=recurringPreviewDocument(referenced,'0.16',new Date('2030-12-03T18:00:00Z'));
 expect(props.commercialNotes).toBe('Servicio de prueba, diciembre 2030.');
 expect(props.cfdi.conceptos[0]).toMatchObject({noIdentificacion:'LIC-MENS',descripcion:'Licencia mensual',claveProdServ:'81112501',claveUnidad:'E48',objetoImp:'02',cantidad:2,valorUnitario:125.25,importe:250.5});
 expect(props.cfdi.receptor).toMatchObject({nombre:'Receptor de referencia',rfc:'BBB010101BBB'});
 const {text,totalPages}=await extractText(new Uint8Array(await renderToBuffer(CfdiDocument(props))),{mergePages:true});
 expect(totalPages).toBe(1);expect(String(text)).toContain('81112501');expect(String(text)).toContain('LIC-MENS');
 for(const internal of ['Corrección autorizada','81111801','TEST-1','admin@example.test','Preaviso'])expect(String(text)).not.toContain(internal);
 expect(props.cfdi.timbre.uuid).toBe('');expect(props.cfdi.metodoPago).toBeNull();
});
it('keeps a zero rate explicit and uses decimal rounding for the period subtotal',()=>{
 expect(recurringPreviewDocument(data,'0').cfdi).toMatchObject({totalImpuestosTrasladados:0,total:250.5});
 const tiny={...data,terms:{...data.terms,lines:[{...data.terms.lines[0],quantity:'3',unitPrice:'0.015'}]}};
 expect(recurringPreviewDocument(tiny,'0.16').cfdi).toMatchObject({subTotal:.05,totalImpuestosTrasladados:.01,total:.06});
});

it('prints the saved monthly adjustments and saved VAT without changing the agreement or leaking audit notes',()=>{
 const before=JSON.stringify(data.terms);
 const adjusted:RecurringPreview={...data,preparation:{schemaVersion:1,start:data.start,end:data.end,termsRevision:1,revision:3,mode:'manual',status:'pending_review',vatRate:'0.16',paymentMethod:'PUE',paymentForm:'03',
  lines:[{lineId:'a',sku:'NP EXACTO 01',description:'Licencias ajustadas',quantity:'5',unitPrice:'200',claveProdServ:'81112501',claveUnidad:'E48',unidad:'Servicio',objetoImp:'02'}],notes:'Servicio diciembre 2030.',sourceFingerprint:'a'.repeat(64),updatedAt:'2030-12-03T18:00:00Z',updatedBy:'synthetic',approvedAt:null,approvedBy:null}};
 const props=recurringPreviewDocument(adjusted,'0');
 expect(props.cfdi).toMatchObject({subTotal:1000,totalImpuestosTrasladados:160,total:1160,metodoPago:'PUE',formaPago:'03'});
 expect(props.cfdi.conceptos[0]).toMatchObject({noIdentificacion:'NP EXACTO 01',cantidad:5,valorUnitario:200});
 expect(props.commercialNotes).toBe('Servicio diciembre 2030.');
 expect(JSON.stringify(data.terms)).toBe(before);expect(props.cfdi.timbre.uuid).toBe('');
});
