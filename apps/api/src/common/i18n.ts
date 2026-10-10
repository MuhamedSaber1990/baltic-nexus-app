/** Interface and email languages. English is the default; every text has a Lithuanian version. */
export type Locale = 'en' | 'lt';
export const LOCALES: readonly Locale[] = ['en', 'lt'];

/** Picks the text for a locale. Keeps both languages side by side where the text is written. */
export function tr(locale: Locale | string | null | undefined, text: { en: string; lt: string }): string {
  return locale === 'lt' ? text.lt : text.en;
}
