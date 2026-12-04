import 'server-only';
import {renderToBuffer} from '@react-pdf/renderer';
import type {RecurringInvoiceRecord} from '@/lib/domain/recurring-invoice';
import {readInvoiceStamp} from '@/lib/domain/invoice-stamp';
import {CfdiDocument} from './cfdi-document';
import {parseCfdiXml} from './cfdi-xml';
import {buildCfdiQrDataUrl} from './cfdi-qr';

/** Same PDF for the download and email attachment, always from the stored XML. */
export async function renderRecurringStampedInvoice(record:RecurringInvoiceRecord){
 if(record.status!=='stamped'||!record.uuid||!record.xmlBase64)throw Error('La factura no está timbrada');
 readInvoiceStamp(record.xmlBase64,record.uuid);
 const cfdi=parseCfdiXml(record.xmlBase64);
 return renderToBuffer(CfdiDocument({cfdi,proposalNumber:`Suscripción · ${record.start}`,
  qrDataUrl:await buildCfdiQrDataUrl(cfdi),commercialNotes:record.input.notes}));
}
