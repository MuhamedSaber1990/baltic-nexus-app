import { describe, expect, it } from 'vitest';
import { placeOf, signature } from '../src/govilnius/host.js';
import { templateSubject, templateText } from '../src/govilnius/visit-mail.js';

const host = (city: string | null) => ({ id: 'h', name: 'Sample Host', city });

describe('visit host', () => {
  it('names the place in English and in the Lithuanian cases emails need', () => {
    expect(placeOf(host('Kaunas'))).toEqual({ en: 'Kaunas', ltAcc: 'Kauną', ltLoc: 'Kaune' });
    expect(placeOf(host('Šiauliai'))).toEqual({ en: 'Šiauliai', ltAcc: 'Šiaulius', ltLoc: 'Šiauliuose' });
    expect(placeOf(host(null))).toEqual({ en: 'Lithuania', ltAcc: 'Lietuvą', ltLoc: 'Lietuvoje' });
  });

  it('signs visit emails with the host, not a fixed agency', () => {
    const c = { company: 'Acme', refNo: 'GV-2026-001', startDate: '2026-11-02', endDate: '2026-11-03', location: null, link: null, host: host('Kaunas') };
    expect(templateSubject('reminder', c, 'en')).toBe('Reminder: Acme visit to Kaunas');
    expect(templateSubject('reminder', c, 'lt')).toBe('Priminimas: Acme vizitas į Kauną');
    expect(templateText('thank_you', c, 'Ann', 'en')).toContain('Thank you for visiting Kaunas.');
    expect(templateText('thank_you', c, 'Ann', 'lt')).toMatch(/Pagarbiai\n„Sample Host“/);
    expect(signature(c.host, 'en')).toBe('Sample Host');
  });
});
