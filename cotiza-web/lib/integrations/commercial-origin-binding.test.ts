import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only',()=>({}));
const m=vi.hoisted(()=>({ saved:vi.fn(), confirm:vi.fn() }));
vi.mock('@/lib/db/invoice-preparations',()=>({getCommittedCommercialBinding:m.saved}));
vi.mock('./digestor-fiscal',()=>({confirmBillingDraftOrigin:m.confirm}));
import {confirmSavedCommercialOrigin} from './commercial-origin-binding';
const evidence={event_id:'ipr_'+'a'.repeat(64),event_sha256:'a'.repeat(64),
  event_payload:JSON.stringify({input:{itemsFingerprint:'b'.repeat(64)}})};
const receipt={confirmed:true,draft_id:'draft',event_id:evidence.event_id,event_sha256:evidence.event_sha256,
  commercial_origin:{cotiza_tenant_id:'tenant',proposal_id:'proposal',revision_fingerprint:'b'.repeat(64)}};
beforeEach(()=>{
  vi.resetAllMocks();vi.stubEnv('DIGESTOR_CDC_ORIGIN_ENABLED','true');vi.stubEnv('DIGESTOR_FISCAL_TENANT_ID','tenant');
  m.saved.mockResolvedValue(evidence);m.confirm.mockResolvedValue(receipt);
});
afterEach(()=>vi.unstubAllEnvs());
it('does nothing for another company or sandbox',async()=>{
  expect((await confirmSavedCommercialOrigin('other','proposal','draft')).state).toBe('not_required');
  vi.stubEnv('DIGESTOR_FISCAL_SANDBOX_TENANT_ID','tenant');
  expect((await confirmSavedCommercialOrigin('tenant','proposal','draft')).state).toBe('not_required');
  expect(m.saved).not.toHaveBeenCalled();expect(m.confirm).not.toHaveBeenCalled();
});
it('requires a saved link and never sends a reconstructed receipt',async()=>{
  m.saved.mockResolvedValue(null);
  await expect(confirmSavedCommercialOrigin('tenant','proposal','draft')).rejects.toThrow();
  expect(m.confirm).not.toHaveBeenCalled();
});
it.each([{draft_id:'other'},{event_sha256:'c'.repeat(64)},
  {commercial_origin:{cotiza_tenant_id:'other',proposal_id:'proposal',revision_fingerprint:'b'.repeat(64)}}])(
  'rejects a confirmation for a different link or event',async changed=>{
    m.confirm.mockResolvedValue({...receipt,...changed});
    await expect(confirmSavedCommercialOrigin('tenant','proposal','draft')).rejects.toThrow();
  });
it('replays exactly the same persisted evidence after a lost response',async()=>{
  m.confirm.mockRejectedValueOnce(new Error('response lost'));
  await expect(confirmSavedCommercialOrigin('tenant','proposal','draft')).rejects.toThrow();
  expect((await confirmSavedCommercialOrigin('tenant','proposal','draft')).state).toBe('confirmed');
  expect(m.confirm).toHaveBeenNthCalledWith(1,'draft',evidence);
  expect(m.confirm).toHaveBeenNthCalledWith(2,'draft',evidence);
});
