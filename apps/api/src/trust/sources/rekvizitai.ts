import { htmlText, parseEuros, SourceError, USER_AGENT, type CompanySource, type Observation } from './types.js';

/**
 * Rekvizitai (rekvizitai.vz.lt) company pages. Run only when an admin asks. It respects robots.txt, sends a clear
 * User-Agent, makes at most one request every 10 seconds, and caches results for a day.
 */
export const REKVIZITAI = 'https://rekvizitai.vz.lt';
export const searchUrl = (code: string) =>
  `${REKVIZITAI}/imones/1/?${new URLSearchParams({ scrollTo: 'searchForm', company_code: code, name: '', search_word: '', catUrlKey: '', resetFilter: '0', order: '1', redirected: '1' })}`;

/** True when robots.txt lets any crawler (or ours) fetch `path`. Longest matching rule wins; Allow wins ties. */
export function robotsAllows(robots: string, path: string, agent = 'BalticNexusBot'): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(); const val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase()); lastWasAgent = true;
    } else if ((key === 'allow' || key === 'disallow') && cur) {
      lastWasAgent = false;
      if (val) cur.rules.push({ allow: key === 'allow', path: val });
    } else lastWasAgent = false;
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.toLowerCase().includes(a)));
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
  let best: { allow: boolean; path: string } | null = null;
  for (const r of rules) {
    const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return best ? best.allow : true;
}

/** The company page link from a search-by-code result page, or null when nothing matched. */
export function parseRekvizitaiSearch(html: string): string | null {
  const m = /<a\s+href="(https:\/\/rekvizitai\.vz\.lt\/imone\/[a-z0-9_-]+\/)"[^>]*class="company-title/i.exec(html)
    ?? /href="(https:\/\/rekvizitai\.vz\.lt\/imone\/[a-z0-9_-]+\/)"/i.exec(html);
  return m ? m[1] : null;
}

interface LdOrg { '@type'?: string; name?: string; legalName?: string; identifier?: { value?: string } | string; vatID?: string; foundingDate?: string;
  numberOfEmployees?: { value?: number | string } | number; address?: { streetAddress?: string; postalCode?: string; addressLocality?: string } | string }

function jsonLd(html: string): LdOrg | null {
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const v = JSON.parse(m[1]) as LdOrg | LdOrg[];
      const org = (Array.isArray(v) ? v : [v]).find((x) => x['@type'] === 'Organization' || x['@type'] === 'Corporation' || x['@type'] === 'LocalBusiness');
      if (org) return org;
    } catch { /* not JSON we understand */ }
  }
  return null;
}

/** The value cell after a `<td class="name">Label</td>` row. */
function cell(html: string, labelRe: RegExp): string | null {
  const re = new RegExp(`<td class="name">\\s*${labelRe.source}[\\s\\S]*?</td>\\s*<td class="value[^"]*">([\\s\\S]*?)</td>`, 'i');
  const m = re.exec(html);
  return m ? htmlText(m[1]) : null;
}

/** Parses a company page: identity, VAT, address, registration date, employees, latest revenue and profit, and status. */
export function parseRekvizitaiCompany(html: string, url: string): Observation {
  const ld = jsonLd(html);
  const facts: { field: string; value: string }[] = [];
  const put = (field: string, value: string | null | undefined) => { if (value && value.trim()) facts.push({ field, value: value.trim() }); };
  const code = (typeof ld?.identifier === 'object' ? ld.identifier.value : ld?.identifier) ?? /<span id="ccode">\s*(\d+)\s*</.exec(html)?.[1];
  if (!code) throw new SourceError('Rekvizitai changed its page layout: the company code was not found. Enter the facts by hand.');
  put('companyCode', String(code));
  put('legalName', ld?.legalName ?? ld?.name ?? htmlText(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? ''));
  put('vatCode', ld?.vatID ?? /<span id="pcode">\s*([A-Z]{2}\d+)\s*</.exec(html)?.[1]);
  const a = ld?.address;
  put('address', typeof a === 'object' && a?.streetAddress ? [a.streetAddress, [a.postalCode, a.addressLocality].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    : typeof a === 'string' ? a : htmlText(/<span id="copy_address">([\s\S]*?)<\/span>/i.exec(html)?.[1] ?? ''));
  put('foundedAt', /^\d{4}-\d{2}-\d{2}/.test(ld?.foundingDate ?? '') ? ld!.foundingDate!.slice(0, 10) : null);
  const n = ld?.numberOfEmployees;
  const emp = typeof n === 'object' ? n?.value : n;
  const empText = emp != null ? String(emp) : cell(html, /Darbuotojai/)?.replace(/[^\d\s].*$/, '');
  if (empText) { const v = Number.parseInt(empText.replace(/\s/g, ''), 10); if (Number.isFinite(v)) put('employees', String(v)); }

  const bankrupt = /<div class="bankruptInfo">([\s\S]*?)<\/div>/i.exec(html);
  if (bankrupt) {
    const t = htmlText(bankrupt[1]);
    const flags = [/bankrut/i.test(t) && 'bankruptcy', /likvid/i.test(t) && 'liquidation', /išregistruot/i.test(t) && 'deregistered', /restruktūriz/i.test(t) && 'restructuring'].filter(Boolean) as string[];
    put('status', /išregistruot/i.test(t) ? 'DEREGISTERED' : /bankrut/i.test(t) ? 'BANKRUPT' : /likvid/i.test(t) ? 'LIQUIDATION' : t.slice(0, 120));
    facts.push({ field: 'flags', value: flags.join(',') });
  } else {
    put('status', 'ACTIVE');
    facts.push({ field: 'flags', value: '' });
  }

  // Latest year only; the full history is on the /apyvarta/ page.
  const financials: Observation['financials'] = [];
  const rev = /<div class="name">Pardavimo pajamos<\/div>\s*<div class="value">([\s\S]*?)<\/div>/i.exec(html);
  const prof = /<div class="name">Grynasis pelnas<\/div>\s*<div class="value">([\s\S]*?)<\/div>/i.exec(html);
  const year = (s: string | undefined) => Number(/\((\d{4}) m\.\)/.exec(s ?? '')?.[1]) || null;
  const y = year(rev?.[1]) ?? year(prof?.[1]);
  if (y) {
    const amount = (s: string | undefined) => (s ? parseEuros(htmlText(s.replace(/<span class="extra-info">[\s\S]*?<\/span>/i, '').replace(/<a [\s\S]*$/i, ''))) : null);
    financials.push({ year: y, revenueEur: amount(rev?.[1]), profitEur: year(prof?.[1]) === y ? amount(prof?.[1]) : null, employees: null });
  }
  return { source: 'REKVIZITAI', sourceUrl: url, facts, financials };
}

/** Parses the yearly revenue history table on the /apyvarta/ page. */
export function parseRekvizitaiFinances(html: string): Observation['financials'] {
  const table = /<table class="finances-history">([\s\S]*?)<\/table>/i.exec(html)?.[1];
  if (!table) return [];
  const header = [...(/<thead>([\s\S]*?)<\/thead>/i.exec(table)?.[1] ?? '').matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => htmlText(m[1]).toLowerCase());
  const revCol = header.findIndex((h) => h.startsWith('pardavimo pajamos'));
  const profCol = header.findIndex((h) => h.startsWith('grynasis pelnas'));
  const out: Observation['financials'] = [];
  for (const row of table.matchAll(/<tr>\s*<th scope="row">\s*(\d{4})\s*<\/th>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[2].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => htmlText(m[1]));
    const at = (col: number) => (col > 0 && cells[col - 1] ? parseEuros(cells[col - 1]) : null);
    out.push({ year: Number(row[1]), revenueEur: at(revCol), profitEur: at(profCol), employees: null });
  }
  return out.sort((a, b) => a.year - b.year);
}

const DAY = 24 * 3600_000;

export class RekvizitaiSource implements CompanySource {
  readonly key = 'rekvizitai';
  readonly source = 'REKVIZITAI' as const;
  readonly label = 'Rekvizitai (rekvizitai.vz.lt)';
  private nextAt = 0;
  private robots: { at: number; text: string } | null = null;
  private readonly cache = new Map<string, { at: number; obs: Observation }>();

  constructor(private readonly http: typeof fetch = (input, init) => fetch(input, init), private readonly minIntervalMs = 10_000,
    private readonly sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {}

  /** One request at a time, at least `minIntervalMs` apart. */
  private async get(url: string): Promise<string> {
    const wait = this.nextAt - Date.now();
    this.nextAt = Math.max(Date.now(), this.nextAt) + this.minIntervalMs;
    if (wait > 0) await this.sleep(wait);
    let res: Response;
    try {
      res = await this.http(url, { headers: { 'user-agent': USER_AGENT, accept: 'text/html,text/plain' }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new SourceError(`Rekvizitai did not answer: ${(e as Error).message}. Try again later or enter the facts by hand.`);
    }
    if (res.status === 404) return '';
    if (!res.ok) throw new SourceError(`Rekvizitai answered ${res.status}${res.status === 403 || res.status === 429 ? ' (blocked or rate limited)' : ''}. Try again later or enter the facts by hand.`);
    return res.text();
  }

  private async allowed(url: string) {
    if (!this.robots || Date.now() - this.robots.at > DAY) this.robots = { at: Date.now(), text: await this.get(`${REKVIZITAI}/robots.txt`) };
    const u = new URL(url);
    return robotsAllows(this.robots.text, u.pathname + u.search);
  }

  async lookup(code: string): Promise<Observation> {
    const hit = this.cache.get(code);
    if (hit && Date.now() - hit.at < DAY) return hit.obs;
    const search = searchUrl(code);
    if (!(await this.allowed(search))) throw new SourceError('Rekvizitai’s robots.txt does not allow its search page to be fetched.');
    const page = parseRekvizitaiSearch(await this.get(search));
    if (!page) throw new SourceError(`Rekvizitai has no company with code ${code}.`);
    if (!(await this.allowed(page))) throw new SourceError('Rekvizitai’s robots.txt does not allow company pages to be fetched.');
    const obs = parseRekvizitaiCompany(await this.get(page), page);
    if (obs.facts.find((f) => f.field === 'companyCode')?.value !== code) throw new SourceError(`Rekvizitai returned a different company for code ${code}.`);
    const history = `${page}apyvarta/`;
    if (await this.allowed(history)) {
      const years = parseRekvizitaiFinances(await this.get(history));
      if (years.length) obs.financials = years;
    }
    this.cache.set(code, { at: Date.now(), obs });
    return obs;
  }
}
