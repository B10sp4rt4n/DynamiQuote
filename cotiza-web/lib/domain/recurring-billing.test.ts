import { expect, it } from "vitest";
import { readInvoiceIdentity } from "./invoice-stamp";
import { effectiveInvoiceFiscalState, invoiceNetSubtotal, recurringPeriodSubtotal } from "./recurring-billing";
import type { RecurringTerms } from "./recurring-services";
import { INVOICE_BASE64, INVOICE_UUID, INVOICE_XML } from "@/tests/fixtures/synthetic-invoice";
it("reads invoice identity from the validated namespaces",()=>{
  expect(readInvoiceIdentity(INVOICE_BASE64,INVOICE_UUID)).toMatchObject({uuid:INVOICE_UUID,emitterRfc:"AAA010101AAA",receptorRfc:"BBB010101BBB",currency:"MXN",subtotal:"100.00"});
  const xml=INVOICE_XML.replace('<cfdi:Emisor','<foreign:Emisor xmlns:foreign="https://invalid.test" Rfc="FAKE"/><cfdi:Emisor');
  expect(readInvoiceIdentity(Buffer.from(xml).toString('base64'),INVOICE_UUID).emitterRfc).toBe('AAA010101AAA');
});
it("compares complete period subtotals with decimal arithmetic and one final cent rounding",()=>{
  const terms={lines:[{quantity:'2',unitPrice:'125.2500'},{quantity:'3',unitPrice:'0.0017'}]} as RecurringTerms;
  expect(recurringPeriodSubtotal(terms)).toBe('250.51');expect(invoiceNetSubtotal('260.510000','10')).toBe('250.51');
  expect(()=>invoiceNetSubtotal('10','11')).toThrow();expect(()=>invoiceNetSubtotal('1e2','0')).toThrow();
});
it("expires positive observations after 24 hours without erasing confirmed cancellation",()=>{
  const now=Date.parse('2030-01-02T12:00:00Z');
  expect(effectiveInvoiceFiscalState('current','2030-01-02T11:00:00Z',now)).toBe('current');
  for(const at of [null,'2030-01-01T11:59:59Z','2030-01-03T12:00:00Z'])expect(effectiveInvoiceFiscalState('current',at,now)).toBe('unverified');
  expect(effectiveInvoiceFiscalState('cancelled','2020-01-01T00:00:00Z',now)).toBe('cancelled');
});
