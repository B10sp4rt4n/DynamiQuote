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
it('renders amounts, coverage, recipient and the approval hold without inventing fiscal identity',async()=>{
 const props=recurringPreviewDocument(data,'0.16',new Date('2030-12-03T18:00:00Z'));
 expect(props.cfdi).toMatchObject({subTotal:250.5,totalImpuestosTrasladados:40.08,total:290.58,timbre:{uuid:''},metodoPago:null});
 const buffer=await renderToBuffer(CfdiDocument(props));
 const {text,totalPages}=await extractText(new Uint8Array(buffer),{mergePages:true});
 expect(totalPages).toBe(1);
 const result=String(text);
 for(const value of ['PREVIO / POR VALIDAR','2030-12-31','admin@example.test','Preaviso: 2','Sin timbrar y sin enviar','Pendiente de completar','$290.58'])expect(result).toContain(value);
 expect(result).not.toContain('Folio fiscal (UUID)');
 expect(result).not.toContain('Sello digital del SAT');
});
it('keeps a zero rate explicit and uses decimal rounding for the period subtotal',()=>{
 expect(recurringPreviewDocument(data,'0').cfdi).toMatchObject({totalImpuestosTrasladados:0,total:250.5});
 const tiny={...data,terms:{...data.terms,lines:[{...data.terms.lines[0],quantity:'3',unitPrice:'0.015'}]}};
 expect(recurringPreviewDocument(tiny,'0.16').cfdi).toMatchObject({subTotal:.05,totalImpuestosTrasladados:.01,total:.06});
});
