import { SourceError, USER_AGENT, type CompanySource, type Observation } from './types.js';

/**
 * Lithuanian Registry Centre, register of legal entities (JAR), through the open data API at get.data.gov.lt.
 * One call returns name, code, registration and deregistration dates, legal form and legal status.
 * The registered address is not in this dataset as text, so it comes from other sources.
 */
export const JAR_URL = 'https://get.data.gov.lt/datasets/gov/rc/jar/iregistruoti/JuridinisAsmuo';
const SELECT = 'select(_id,ja_kodas,ja_pavadinimas,reg_data,isreg_data,stat_data,forma.kodas,forma.pavadinimas,forma.name,statusas.kodas,statusas.pavadinimas,statusas.name)';

export const jarQueryUrl = (code: string) => `${JAR_URL}?ja_kodas=${encodeURIComponent(code)}&${SELECT}`;
export const jarPublicUrl = (code: string) => `${JAR_URL}?ja_kodas=${encodeURIComponent(code)}`;

interface JarRow {
  ja_kodas: number | string; ja_pavadinimas?: string | null; reg_data?: string | null; isreg_data?: string | null; stat_data?: string | null;
  forma?: { kodas?: number; pavadinimas?: string | null; name?: string | null } | null;
  statusas?: { kodas?: number; pavadinimas?: string | null; name?: string | null } | null;
}

/** JAR legal status codes (formos_statusai/Statusas) mapped to a normalized status and negative flags. */
export function jarStatus(code: number | undefined, name: string | null | undefined, deregistered: boolean): { status: string; flags: string[] } {
  if (deregistered || code === 10 || code === 12) return { status: 'DEREGISTERED', flags: ['deregistered'] };
  if (code === 5 || code === 6 || code === 13) return { status: 'BANKRUPT', flags: ['bankruptcy'] };
  if (code === 7 || code === 9 || code === 11) return { status: 'LIQUIDATION', flags: ['liquidation'] };
  if (code === 4) return { status: 'ACTIVE', flags: ['restructuring'] };
  if (code === undefined || code === 0 || code === 1 || code === 2 || code === 3 || code === 8) return { status: 'ACTIVE', flags: [] };
  return { status: name ?? `Status ${code}`, flags: [] };
}

/** Parses a JAR API response into an observation. Throws when the company is not in the register. */
export function parseRegistry(body: unknown, code: string): Observation {
  const rows = (body as { _data?: JarRow[] } | null)?._data ?? [];
  const row = rows.find((r) => String(r.ja_kodas) === code) ?? rows[0];
  if (!row) throw new SourceError(`The Registry Centre has no legal entity with code ${code}.`);
  const { status, flags } = jarStatus(row.statusas?.kodas, row.statusas?.name ?? row.statusas?.pavadinimas, !!row.isreg_data);
  const facts = [
    { field: 'companyCode', value: String(row.ja_kodas) },
    { field: 'legalName', value: row.ja_pavadinimas ?? '' },
    { field: 'foundedAt', value: row.reg_data ?? '' },
    { field: 'legalForm', value: row.forma?.pavadinimas ?? row.forma?.name ?? '' },
    { field: 'status', value: status },
    { field: 'flags', value: flags.join(',') },
  ].filter((f) => f.value !== '' || f.field === 'flags');
  return { source: 'REGISTRY', sourceUrl: jarPublicUrl(code), facts, financials: [] };
}

export class RegistrySource implements CompanySource {
  readonly key = 'registry';
  readonly source = 'REGISTRY' as const;
  readonly label = 'Registry Centre (data.gov.lt)';
  constructor(private readonly http: typeof fetch = (input, init) => fetch(input, init)) {}

  async lookup(code: string): Promise<Observation> {
    let res: Response;
    try {
      res = await this.http(jarQueryUrl(code), { headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new SourceError(`The Registry Centre open data API (get.data.gov.lt) did not answer: ${(e as Error).message}. Try again later or enter the facts by hand.`);
    }
    if (!res.ok) throw new SourceError(`The Registry Centre open data API answered ${res.status}. Try again later or enter the facts by hand.`);
    return parseRegistry(await res.json(), code);
  }
}
