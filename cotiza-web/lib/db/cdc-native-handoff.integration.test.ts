import { writeFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));

const url=process.env.COTIZA_TEST_DATABASE_URL;
const proofPath=process.env.CDC_NATIVE_PROOF_PATH;
const run=url&&proofPath?it:it.skip;

run('persists the exact draft from Digestor and exports its committed evidence for CIMA',async()=>{
  const target=new URL(url!);
  if(!['127.0.0.1','localhost','[::1]'].includes(target.hostname)||target.pathname!=='/cotiza_synthetic')
    throw Error('Named disposable loopback database required');
  process.env.DATABASE_URL=url;
  const {prisma}=await import('./prisma');
  const {saveProposalInvoiceDraftByTenant}=await import('./proposal-invoices');
  const {getCommittedCommercialBinding}=await import('./invoice-preparations');
  const {invoiceBasisFingerprint}=await import('@/lib/domain/invoice-profile');
  const draftId=process.env.CDC_NATIVE_DRAFT_ID!,proposalId='cdc-native-operation',tenantId='cdc-native-tenant';
  const fingerprint=invoiceBasisFingerprint({proposalId,formal:{currency:'MXN'},
    items:[{itemNumber:1,sku:'TEST-EDR',description:'Servicio sintetico',quantity:1,priceUnit:100}]});
  expect(fingerprint).toBe(process.env.CDC_NATIVE_FINGERPRINT);
  try{
    await prisma.proposals.create({data:{proposal_id:proposalId,tenant_id:tenantId,status:'draft',outcome:'won',
      created_by:'cdc-native-operator',created_at:new Date()}});
    const preparation={actorUserId:'cdc-native-operator',emitter:{rfc:'AAA010101AAA',name:'EMISOR SINTETICO',regimen:'601',zip:'01000'},
      missingFields:[],input:{customerName:'RECEPTOR SINTETICO',customerRfc:'BBB010101BBB',customerRegimen:'601',
        customerUseCfdi:'G03',customerZip:'01000',paymentForm:'03' as const,paymentMethod:'PUE' as const,itemsFingerprint:fingerprint,
        fiscalItems:[{itemNumber:1,satProductCode:'80101500',unitCode:'E48',catalogVersion:'b'.repeat(64),classificationEventId:'fcl_'+'c'.repeat(64)}]}};
    expect(await saveProposalInvoiceDraftByTenant(tenantId,proposalId,draftId,null,preparation)).toBe(true);
    const first=await getCommittedCommercialBinding(tenantId,proposalId,draftId);
    expect(first).not.toBeNull();
    // Lost response after Cotiza committed: replay must preserve one saved link/event.
    expect(await saveProposalInvoiceDraftByTenant(tenantId,proposalId,draftId,null,preparation)).toBe(true);
    const repeated=await getCommittedCommercialBinding(tenantId,proposalId,draftId);
    expect(repeated).toEqual(first);
    expect(await prisma.proposal_audit_events.count({where:{tenant_id:tenantId,proposal_id:proposalId,event_type:'invoice_preparation_saved'}})).toBe(1);
    expect(await getCommittedCommercialBinding('other-tenant',proposalId,draftId)).toBeNull();
    writeFileSync(proofPath!,JSON.stringify(first));
  }finally{await prisma.$disconnect();}
});
