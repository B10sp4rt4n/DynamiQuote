import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
const m=vi.hoisted(()=>({query:vi.fn(),ddl:vi.fn()}));
vi.mock('@/lib/db/prisma',()=>({prisma:{$queryRaw:m.query,$executeRawUnsafe:m.ddl}}));
beforeEach(()=>{vi.resetModules();m.query.mockReset();m.ddl.mockReset();});
it('reads an existing policy table without requiring CREATE from the runtime role',async()=>{
 m.query.mockResolvedValueOnce([{present:true}]).mockResolvedValue([]);
 m.ddl.mockRejectedValue(new Error('permission denied for schema public'));
 const {getMarginPolicyByTenant}=await import('./margin-policies');
 expect(await getMarginPolicyByTenant('synthetic')).toMatchObject({tenantId:'synthetic',minMarginPct:10,maxMarginPct:35});
 await getMarginPolicyByTenant('synthetic');
 expect(m.ddl).not.toHaveBeenCalled();expect(m.query).toHaveBeenCalledTimes(3);
});
it('retains bootstrap for a genuinely absent table and does it once',async()=>{
 m.query.mockResolvedValueOnce([{present:false}]).mockResolvedValue([]);m.ddl.mockResolvedValue(0);
 const {getMarginPolicyByTenant}=await import('./margin-policies');
 await getMarginPolicyByTenant('synthetic');await getMarginPolicyByTenant('synthetic');
 expect(m.ddl).toHaveBeenCalledTimes(1);expect(m.ddl.mock.calls[0][0]).toContain('CREATE TABLE IF NOT EXISTS tenant_margin_policies');
});
it('fails a catalog lookup without attempting a schema change',async()=>{
 m.query.mockRejectedValue(new Error('catalog unavailable'));
 const {getMarginPolicyByTenant}=await import('./margin-policies');
 await expect(getMarginPolicyByTenant('synthetic')).rejects.toThrow('catalog unavailable');
 expect(m.ddl).not.toHaveBeenCalled();
});
