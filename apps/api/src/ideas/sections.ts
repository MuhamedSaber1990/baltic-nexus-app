import type { IdeaSection, IdeaSectionKind } from '../generated/prisma/client.js';

export const SECTION_KINDS = ['PROBLEM', 'SOLUTION', 'MONETIZATION', 'MARKET_RESEARCH', 'DESIGN_DOC', 'FINANCIALS', 'PORTFOLIO', 'PITCH_VIDEO'] as const satisfies readonly IdeaSectionKind[];
/** Sections that can carry a PDF next to their text. */
export const DOCUMENT_KINDS: readonly IdeaSectionKind[] = ['DESIGN_DOC', 'FINANCIALS', 'MARKET_RESEARCH', 'PORTFOLIO'];

const VIDEO_HOSTS = ['youtube.com', 'youtu.be', 'vimeo.com', 'loom.com'];

/** Pitch videos must be YouTube, Vimeo or Loom links over https. */
export function isVideoUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/^(www|m|player)\./, '');
    return VIDEO_HOSTS.includes(host);
  } catch { return false; }
}

const order = (k: IdeaSectionKind) => SECTION_KINDS.indexOf(k);

/** The author's full view of every section. */
export function authorSections(rows: IdeaSection[]) {
  return [...rows].sort((a, b) => order(a.kind) - order(b.kind)).map((s) => ({
    kind: s.kind, locked: s.locked, visible: true, body: s.body, url: s.url, document: s.documentKey ? { name: s.documentName } : null, updatedAt: s.updatedAt,
  }));
}

/**
 * What someone who is not the author sees: unlocked sections and sections unlocked for them in full,
 * other locked sections only by their kind. Locked bodies, links and documents never leave this function.
 */
export function viewerSections(rows: IdeaSection[], granted: ReadonlySet<IdeaSectionKind> = new Set()) {
  return [...rows].sort((a, b) => order(a.kind) - order(b.kind)).map((s) => {
    if (s.locked && !granted.has(s.kind)) return { kind: s.kind, locked: true, visible: false };
    return { kind: s.kind, locked: s.locked, visible: true, body: s.body, url: s.url, document: s.documentKey ? { name: s.documentName } : null, updatedAt: s.updatedAt };
  });
}
