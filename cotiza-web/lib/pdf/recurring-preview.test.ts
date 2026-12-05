import {expect,it,vi} from 'vitest';
import {renderToBuffer} from '@react-pdf/renderer';
import {extractText} from 'unpdf';
vi.mock('server-only',()=>({}));
import {recurringPreviewDocument} from './recurring-preview';
import {CfdiDocument} from './cfdi-document';
import {recurringPrefacturaDocument} from './recurring-prefactura';
import type {RecurringInvoiceRecord} from '@/lib/domain/recurring-invoice';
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

it('keeps the subscription prefactura in the CFDI column layout without inventing a stamp or reserving the estimated folio',async()=>{
 const record:RecurringInvoiceRecord={schemaVersion:1,start:'2030-12-01',end:'2031-01-01',revision:2,preparationRevision:4,
  sourceFingerprint:'a'.repeat(64),catalogVersion:'b'.repeat(64),status:'draft',draftId:'synthetic-draft',uuid:null,xmlBase64:null,
  exchangeRateDate:null,missingFields:[],readyToStamp:true,updatedAt:'2030-12-04T18:00:00Z',updatedBy:'synthetic',
  totals:{subtotal:2681,taxes:428.96,total:3109.96},input:{currency:'MXN',customerName:'Receptor sintético',customerRfc:'BBB010101BBB',
   customerRegimen:'601',customerZip:'01000',customerUseCfdi:'G03',emitterName:'Emisor sintético',emitterRfc:'AAA010101AAA',
   emitterRegimen:'601',placeOfIssue:'01000',paymentMethod:'PUE',paymentForm:'03',notes:'Servicio de prueba, diciembre 2030.',
   items:[{sku:'EDR-MENS',description:'Renta Protección Computadoras Mensual EDR',quantity:16,unitPrice:80,satProductCode:'81112501',unitCode:'E48',taxRate:.16},
    {sku:'VPM-CM B1',description:'Renta Mensual Protección de Cómputo - Vulnerability & Patch Management Combo 1',quantity:16,unitPrice:38,satProductCode:'81112501',unitCode:'E48',taxRate:.16},
    {sku:'DNS-CM B1',description:'Renta Mensual Protección de Cómputo - DNS Filtering Combo 1',quantity:13,unitPrice:61,satProductCode:'81112501',unitCode:'E48',taxRate:.16}]}};
 const remote={id:'synthetic-draft',missingFields:[],readyToStamp:true,stampStatus:'not_sent',status:'ready_to_stamp',
  subtotal:2681,taxes:428.96,total:3109.96,numberingManaged:true,displayFolio:'Sin folio',folio:null};
 const numbering={available:true,year:2030,policy:{prefix:'QA',include_year:false,reset_annually:false,digits:3,next_number:119,revision:1,series:'QA',year:2030,examples:['QA-119']}};
 const before=JSON.stringify({record,remote,numbering});
 const props=recurringPrefacturaDocument(record,remote,numbering);
 const buffer=await renderToBuffer(CfdiDocument(props));
 if(process.env['CFDI_QA_DIR']){const {mkdir,writeFile}=await import('node:fs/promises');await mkdir(process.env['CFDI_QA_DIR'],{recursive:true});await writeFile(`${process.env['CFDI_QA_DIR']}/subscription-prefactura.pdf`,buffer);}
 const result=await extractText(new Uint8Array(buffer),{mergePages:true}),text=String(result.text),compact=text.replace(/\s+/g,'');
 expect(result.totalPages).toBe(1);
 let position=-1;
 for(const header of ['Cantidad','Unidad','Clave','Clave ProdServ','ClaveUnidad','Descripción','Obj. Imp.','Descuento','Valor Unitario','Importe']){
  const next=compact.indexOf(header.replace(/\s+/g,''),position+1);expect(next).toBeGreaterThan(position);position=next;
 }
 for(const value of ['PREFACTURA','QA-119','PUE','Transferencia','81112501','E48','$3,109.96','diciembre 2030','Sin validez fiscal'])expect(text).toContain(value);
 for(const value of ['Folio fiscal (UUID)','Sello digital','Certificado SAT','Ejemplo visual','REFERENCIA:'])expect(text).not.toContain(value);
 expect(props.cfdi.folio).toBeNull();expect(props.cfdi.timbre.uuid).toBe('');
 expect(JSON.stringify({record,remote,numbering})).toBe(before);
 expect(()=>recurringPrefacturaDocument(record,{...remote,total:1},numbering)).toThrow('La prefactura cambió');
 expect(()=>recurringPrefacturaDocument(record,{...remote,stampStatus:'stamped'},numbering)).toThrow('La prefactura cambió');
 expect(()=>recurringPrefacturaDocument(record,{...remote,placeOfIssue:'22000'},numbering)).toThrow('El código postal de expedición cambió');
 expect(recurringPrefacturaDocument(record,{...remote,folio:'119',displayFolio:'QA-119'},numbering)).toMatchObject({cfdi:{folio:'QA-119'},estimatedFolio:null});
 const at='2026-12-05T01:49:13Z';
 for(const [cp,local] of [['11000','2026-12-04T19:49:13'],['22000','2026-12-04T17:49:13'],['77000','2026-12-04T20:49:13']]){
  const candidate=recurringPrefacturaDocument({...record,input:{...record.input,placeOfIssue:cp}},
   {...remote,createdAt:at,preparedAtLocal:local},numbering);
  const pdf=await extractText(new Uint8Array(await renderToBuffer(CfdiDocument(candidate))),{mergePages:true});
  expect(candidate.preparationUsesUtc).toBe(false);
  expect(String(pdf.text)).toContain(`04/12/2026 ${local.slice(11)}`);
 }
 const uncertain=recurringPrefacturaDocument(record,{...remote,createdAt:at,preparedAtLocal:null},numbering);
 const unknownPdf=await extractText(new Uint8Array(await renderToBuffer(CfdiDocument(uncertain))),{mergePages:true});
 expect(uncertain.preparationUsesUtc).toBe(true);
 expect(String(unknownPdf.text)).toContain('FECHA DE PREPARACIÓN (UTC)');
 expect(String(unknownPdf.text)).toMatch(/05\/12\/2026,?\s+01:49:13/);
});
