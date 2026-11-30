import { beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
vi.mock('server-only',()=>({}));
const m=vi.hoisted(()=>({proposal:vi.fn(),event:vi.fn(),transaction:vi.fn()}));
vi.mock('./prisma',()=>({prisma:{$transaction:m.transaction}}));
vi.mock('@/lib/integrations/digestor-fiscal',()=>({validateSatClassifications:vi.fn()}));
import {getCommittedCommercialBinding} from './invoice-preparations';
const input={customerName:'SYNTHETIC',customerRfc:'AAA010101AAA',customerRegimen:'601',customerUseCfdi:'G03',
  customerZip:'01000',paymentForm:'03',paymentMethod:'PUE',itemsFingerprint:'a'.repeat(64),
  fiscalItems:[{itemNumber:1,satProductCode:'80101500',unitCode:'E48',catalogVersion:'b'.repeat(64),
    classificationEventId:'fcl_'+'c'.repeat(64)}]};
function event(changes:Record<string,unknown>={}){
  const payload=JSON.stringify({version:1,type:'invoice_preparation_saved',tenantId:'tenant',proposalId:'proposal',
    draftId:'draft',actorUserId:'seller',emitter:{rfc:'AAA010101AAA'},input,...changes});
  const hash=createHash('sha256').update(payload).digest('hex');
  return {event_id:'ipr_'+hash,event_hash:hash,payload};
}
beforeEach(()=>{
  vi.resetAllMocks();m.proposal.mockResolvedValue({proposal_id:'proposal'});m.event.mockResolvedValue(event());
  m.transaction.mockImplementation(async fn=>fn({proposals:{findFirst:m.proposal},proposal_audit_events:{findFirst:m.event}}));
});
it('reads the committed proposal and audit from one snapshot, scoped to the same company',async()=>{
  const result=await getCommittedCommercialBinding('tenant','proposal','draft');
  expect(result?.event_payload).toBe(event().payload);
  expect(m.transaction.mock.calls[0][1]).toEqual({isolationLevel:'RepeatableRead'});
  expect(m.proposal.mock.calls[0][0].where).toEqual({tenant_id:'tenant',proposal_id:'proposal',invoice_draft_id:'draft',outcome:'won'});
  expect(m.event.mock.calls[0][0].where.tenant_id).toBe('tenant');
});
it('does not attest when the current saved link is absent',async()=>{
  m.proposal.mockResolvedValue(null);
  expect(await getCommittedCommercialBinding('tenant','proposal','draft')).toBeNull();
  expect(m.event).not.toHaveBeenCalled();
});
it.each([{tenantId:'other'},{proposalId:'other'},{draftId:'other'},{type:'other'}])(
  'rejects matching search results with another exact identity',async changed=>{
    m.event.mockResolvedValue(event(changed));
    expect(await getCommittedCommercialBinding('tenant','proposal','draft')).toBeNull();
  });
it('rejects tampered evidence',async()=>{
  m.event.mockResolvedValue({...event(),payload:event().payload+' '});
  expect(await getCommittedCommercialBinding('tenant','proposal','draft')).toBeNull();
});
