import {beforeEach,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({authorize:vi.fn(),list:vi.fn(),get:vi.fn()}));
vi.mock('next/navigation',()=>({notFound:()=>{throw Error('NOT_FOUND');}}));
vi.mock('@/lib/recurring-access',()=>({authorizeRecurring:mocks.authorize}));
vi.mock('@/lib/db/recurring-services',()=>({listRecurring:mocks.list,getRecurring:mocks.get}));
vi.mock('@/components/servicios/recurring-services-panel',()=>({RecurringServicesPanel:()=>null}));
import RecurringServicesPage from './page';
const id='11111111-1111-4111-8111-111111111111';
const actor={tenantId:'authorized-tenant',actorId:'authorized-actor'};
beforeEach(()=>{vi.clearAllMocks();mocks.authorize.mockResolvedValue(actor);mocks.list.mockResolvedValue({agreements:[],clients:[],hasMore:true,clientsTruncated:false});mocks.get.mockResolvedValue({id});});
it('restores a direct agreement link with the authorized tenant even beyond the first list page',async()=>{
 const page=await RecurringServicesPage({searchParams:Promise.resolve({agreementId:id})});
 expect(mocks.get).toHaveBeenCalledWith(actor,id);expect(page.props.initialAgreement).toEqual({id});expect(page.props.tenantId).toBe(actor.tenantId);
});
it('does not query any agreement when the operator lacks access',async()=>{
 mocks.authorize.mockRejectedValueOnce(Error('Denied'));
 await expect(RecurringServicesPage({searchParams:Promise.resolve({agreementId:id})})).rejects.toThrow('NOT_FOUND');
 expect(mocks.list).not.toHaveBeenCalled();expect(mocks.get).not.toHaveBeenCalled();
});
it('returns not found for a missing or cross-tenant agreement instead of displaying another record',async()=>{
 mocks.get.mockRejectedValueOnce(Error('Acuerdo no encontrado'));
 await expect(RecurringServicesPage({searchParams:Promise.resolve({agreementId:id})})).rejects.toThrow('NOT_FOUND');
});
it.each(['invalid-id',[id,id]])('rejects malformed or repeated agreement identifiers before loading customer data: %s',async agreementId=>{
 await expect(RecurringServicesPage({searchParams:Promise.resolve({agreementId})})).rejects.toThrow('NOT_FOUND');
 expect(mocks.list).not.toHaveBeenCalled();expect(mocks.get).not.toHaveBeenCalled();
});
