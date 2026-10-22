/**
 * A small robots.txt reader for the crawler. It answers two questions: may we fetch this path, and how long
 * must we wait between requests. Rules follow the usual reading: the group naming our user agent wins over
 * the "*" group, the longest matching rule wins, "*" and "$" work as wildcards, and an empty Disallow allows.
 */
export interface RobotsRules {
  allows(path: string): boolean;
  /** From Crawl-delay, in milliseconds. */
  crawlDelayMs?: number;
}

export const ALLOW_ALL: RobotsRules = { allows: () => true };

interface Rule { allow: boolean; pattern: string }
interface Group { agents: string[]; rules: Rule[]; delayMs?: number }

export function parseRobots(text: string, uaToken = 'BalticNexusEventImport'): RobotsRules {
  const groups: Group[] = [];
  let current: Group | undefined;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase(), value = m[2]!.trim();
    if (key === 'user-agent') {
      // Consecutive User-agent lines share one group.
      if (!current || !lastWasAgent) { current = { agents: [], rules: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === 'allow' || key === 'disallow') {
      if (key === 'disallow' && !value) continue; // "Disallow:" with nothing means everything is allowed
      if (value) current.rules.push({ allow: key === 'allow', pattern: value });
    } else if (key === 'crawl-delay') {
      const n = Number(value.replace(',', '.'));
      if (Number.isFinite(n) && n > 0) current.delayMs = Math.round(n * 1000);
    }
  }
  const token = uaToken.toLowerCase();
  const group = groups.find((g) => g.agents.some((a) => a !== '*' && token.includes(a))) ?? groups.find((g) => g.agents.includes('*'));
  if (!group) return ALLOW_ALL;
  const rules = group.rules.map((r) => ({ ...r, re: toRegExp(r.pattern), length: r.pattern.length }));
  return {
    crawlDelayMs: group.delayMs,
    allows(path: string) {
      let best: { allow: boolean; length: number } | undefined;
      for (const r of rules) {
        if (!r.re.test(path)) continue;
        // Longest pattern wins; on a tie, Allow wins.
        if (!best || r.length > best.length || (r.length === best.length && r.allow)) best = { allow: r.allow, length: r.length };
      }
      return best ? best.allow : true;
    },
  };
}

/** A robots pattern as a regular expression: "*" matches anything, a trailing "$" anchors the end. */
function toRegExp(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern).split('*').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}
