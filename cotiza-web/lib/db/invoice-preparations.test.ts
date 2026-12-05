import {createHash} from 'node:crypto';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

vi.mock('server-only',()=>({}));
const m=vi.hoisted(()=>({findFirst:vi.fn(),getDraft:vi.fn(),validate:vi.fn()}));
vi.mock('./prisma',()=>({prisma:{proposal_audit_events:{findFirst:m.findFirst}}}));
vi.mock('./fiscal-classifications',()=>({verifyClassification:vi.fn()}));
vi.mock('@/lib/integrations/digestor-fiscal',()=>({getBillingDraft:m.getDraft,validateSatClassifications:m.validate}));
import {invoiceExchangeRateIsCurrent} from './invoice-preparations';

function evidence(zip:string,date:string){
 const payload=JSON.stringify({tenantId:'tenant',proposalId:'proposal',draftId:'draft',emitter:{zip},
  input:{exchangeRate:'19.50',exchangeRateDate:date}});
 const event_hash=createHash('sha256').update(payload).digest('hex');
 return {payload,event_hash,event_id:`ipr_${event_hash}`};
}

describe('fecha local del tipo de cambio antes de timbrar',()=>{
 beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-05T05:30:00Z'));vi.clearAllMocks();});
 afterEach(()=>vi.useRealTimers());
 it('bloquea USD si el día local ya cambió en el lugar de expedición',async()=>{
  m.findFirst.mockResolvedValue(evidence('77000','2026-12-04'));
  m.getDraft.mockResolvedValue({currency:'USD',placeOfIssue:'77000',placeOfIssueTimezone:'America/Cancun'});
  expect(await invoiceExchangeRateIsCurrent('tenant','proposal','draft')).toBe(false);
 });
 it('acepta sólo la fecha validada cuando coinciden los dos días',async()=>{
  vi.setSystemTime(new Date('2026-12-05T08:30:00Z'));
  m.findFirst.mockResolvedValue(evidence('32690','2026-12-05'));
  m.getDraft.mockResolvedValue({currency:'USD',placeOfIssue:'32690',placeOfIssueTimezone:'America/Ciudad_Juarez'});
  expect(await invoiceExchangeRateIsCurrent('tenant','proposal','draft')).toBe(true);
 });
 it('rechaza un CP distinto o una zona no comprobada',async()=>{
  m.findFirst.mockResolvedValue(evidence('11000','2026-12-04'));
  m.getDraft.mockResolvedValueOnce({currency:'USD',placeOfIssue:'22000',placeOfIssueTimezone:'America/Tijuana'})
    .mockResolvedValueOnce({currency:'USD',placeOfIssue:'11000',placeOfIssueTimezone:null});
  expect(await invoiceExchangeRateIsCurrent('tenant','proposal','draft')).toBe(false);
  expect(await invoiceExchangeRateIsCurrent('tenant','proposal','draft')).toBe(false);
 });
 it('sólo permite sin evidencia los borradores históricos MXN',async()=>{
  m.findFirst.mockResolvedValue(null);
  m.getDraft.mockResolvedValueOnce({currency:'USD'}).mockResolvedValueOnce({currency:'MXN'});
  expect(await invoiceExchangeRateIsCurrent('tenant','proposal','draft')).toBe(false);
  expect(await invoiceExchangeRateIsCurrent('tenant','proposal','draft')).toBe(true);
 });
 it('no autoriza si falla la lectura del borrador',async()=>{
  m.findFirst.mockResolvedValue(evidence('11000','2026-12-04'));
  m.getDraft.mockRejectedValue(new Error('offline'));
  expect(await invoiceExchangeRateIsCurrent('tenant','proposal','draft')).toBe(false);
 });
});
