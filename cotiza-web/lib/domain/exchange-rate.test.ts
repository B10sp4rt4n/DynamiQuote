import { describe, expect, it } from 'vitest';
import { mexicoDate, selectDofRate } from './exchange-rate';
const row = (date: string, rate = '19.7268') => ({ codTipoIndicador: 158, fecha: date, valor: rate });
describe('DOF reference for the invoice date', () => {
  it('uses Mexico City date across the UTC date boundary', () => {
    expect(mexicoDate(new Date('2026-12-02T01:00:00Z'))).toBe('2026-12-01');
  });
  it('uses the newest available publication, recording its actual date', () => {
    const result = selectDofRate({ messageCode: 200, ListaIndicadores: [row('27-11-2026'), row('30-11-2026'), row('01-12-2026')] }, '2026-11-29');
    expect(result).toMatchObject({ rate:'19.7268', publicationDate:'2026-11-27', invoiceDate:'2026-11-29', provider:'DOF' });
  });
  it('rejects conflicting, stale and failed responses instead of inventing a rate', () => {
    for (const payload of [{ messageCode:500 }, { messageCode:200, ListaIndicadores:[row('01-10-2026')] },
      { messageCode:200, ListaIndicadores:[row('01-12-2026'), row('01-12-2026','20')] }])
      expect(() => selectDofRate(payload, '2026-12-01')).toThrow();
  });
});
