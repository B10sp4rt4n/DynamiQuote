import {afterEach,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
const m=vi.hoisted(()=>({prepare:vi.fn()}));
vi.mock('@/lib/db/recurring-preparation',()=>({prepareRecurringAutomatically:m.prepare}));
import {GET} from './route';
afterEach(()=>{vi.unstubAllEnvs();m.prepare.mockReset();});
it('fails closed without a strong secret and rejects unauthenticated runs',async()=>{
 vi.stubEnv('CRON_SECRET','');expect((await GET(new Request('https://cotiza.test/api/cron/recurring-preparation'))).status).toBe(503);
 vi.stubEnv('CRON_SECRET','x'.repeat(64));
 for(const authorization of ['', 'Bearer wrong','Bearer '+'y'.repeat(64)])expect((await GET(new Request('https://cotiza.test/api/cron/recurring-preparation',{headers:{authorization}}))).status).toBe(401);
 expect(m.prepare).not.toHaveBeenCalled();
});
it('runs only the preparation worker with valid server authorization and leaves failures retryable',async()=>{
 vi.stubEnv('CRON_SECRET','x'.repeat(64));const request=()=>new Request('https://cotiza.test/api/cron/recurring-preparation',{headers:{authorization:'Bearer '+'x'.repeat(64)}});
 m.prepare.mockResolvedValue({agreements:1,prepared:1,planned:0});expect(await (await GET(request())).json()).toEqual({agreements:1,prepared:1,planned:0});
 m.prepare.mockRejectedValue(Error('synthetic failure'));expect((await GET(request())).status).toBe(503);
});
