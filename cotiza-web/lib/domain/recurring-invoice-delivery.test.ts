import {expect,it} from 'vitest';
import {buildInvoiceDeliveryMessage,invoiceDeliveryRecordSchema} from './recurring-invoice-delivery';
const input={contactName:'Ana Registrada',clientName:'Cuenta de prueba',emitterName:'Emisor de prueba',start:'2030-12-01',invoice:{uuid:'11111111-2222-4333-8444-555555555555',number:'QA-120',currency:'MXN',total:5120.43}};
it('uses the registered contact and one stable message for the invoice',()=>{
 const result=buildInvoiceDeliveryMessage(input);
 expect(result.subject).toBe('Factura QA-120 · diciembre de 2030 · Emisor de prueba');
 expect(result.text).toMatch(/^Hola, Ana Registrada\./);expect(result.text).toContain('QA-120');expect(result.text).toContain('PDF y XML');
 expect(buildInvoiceDeliveryMessage(input)).toEqual(result);
});
it('uses an explicit company greeting when the contact has no name and sanitizes line breaks',()=>{
 expect(buildInvoiceDeliveryMessage({...input,contactName:' \n '} ).text).toMatch(/^Hola, equipo de Cuenta de prueba\./);
 const result=buildInvoiceDeliveryMessage({...input,contactName:'Ana\r\nRegistrada',emitterName:'Emisor\n de prueba'});
 expect(result.text).toMatch(/^Hola, Ana Registrada\./);expect(result.subject).not.toMatch(/[\r\n]/);
});
it('keeps previous delivery receipts readable without inventing their historical message',()=>{
 const record=invoiceDeliveryRecordSchema.parse({schemaVersion:1,start:'2030-12-01',revision:2,deliveryId:input.invoice.uuid,uuid:input.invoice.uuid,status:'sent',recipient:{contactId:'primary',name:'Ana',email:'ana@example.test'},cc:[],pdfSha256:'a'.repeat(64),xmlSha256:'b'.repeat(64),providerId:'saved',updatedAt:'2030-12-01T12:00:00Z',updatedBy:'synthetic'});
 expect(record.message).toBeUndefined();
});
