'use client';
import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import common from './lt/common';
import nav from './lt/nav';
import auth from './lt/auth';
import events from './lt/events';
import network from './lt/network';
import ideas from './lt/ideas';
import orgs from './lt/orgs';
import govilnius from './lt/govilnius';
import govdata from './lt/govdata';
import vip from './lt/vip';
import dashboard from './lt/dashboard';
import calendar from './lt/calendar';
import admin from './lt/admin';
import account from './lt/account';
import legal from './lt/legal';
import adminops from './lt/adminops';
import social from './lt/social';

export type Locale = 'en' | 'lt';
/** English text is the key; each area file holds its Lithuanian translations. */
const LT: Record<string, string> = { ...common, ...nav, ...auth, ...events, ...network, ...ideas, ...orgs, ...govilnius, ...govdata, ...vip, ...dashboard, ...calendar, ...admin, ...account, ...legal, ...adminops, ...social };
const COOKIE = 'bn_locale';

export type T = (text: string, vars?: Record<string, string | number>) => string;
function translate(locale: Locale, text: string, vars?: Record<string, string | number>) {
  const s = locale === 'lt' ? LT[text] ?? text : text;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

function readCookie(): Locale | null {
  if (typeof document === 'undefined') return null;
  const m = /(?:^|; )bn_locale=(en|lt)/.exec(document.cookie);
  return m ? (m[1] as Locale) : null;
}

const noSubscribe = () => () => {};

const LocaleCtx = createContext<{ locale: Locale; setLocale: (l: Locale) => void; t: T }>({ locale: 'en', setLocale: () => {}, t: (s) => s });

/** Interface language: the cookie wins, then the account setting; English by default. */
export function LocaleProvider({ children, accountLocale, onChange }: { children: ReactNode; accountLocale?: Locale; onChange?: (l: Locale) => void }) {
  const [chosen, setChosen] = useState<Locale | null>(null);
  const cookie = useSyncExternalStore(noSubscribe, readCookie, () => null);
  const locale: Locale = chosen ?? cookie ?? accountLocale ?? 'en';
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const setLocale = useCallback((l: Locale) => {
    document.cookie = `${COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
    setChosen(l);
    onChange?.(l);
  }, [onChange]);
  const t = useCallback<T>((text, vars) => translate(locale, text, vars), [locale]);
  return <LocaleCtx.Provider value={{ locale, setLocale, t }}>{children}</LocaleCtx.Provider>;
}

export const useLocale = () => useContext(LocaleCtx);
/** The translate function for the current language: t('Visits'), t('{n} visits', { n }). */
export const useT = () => useContext(LocaleCtx).t;

/** Date and time formatting in the current language, in Vilnius time. */
export function useFormat() {
  const { locale } = useLocale();
  const tag = locale === 'lt' ? 'lt-LT' : 'en-GB';
  return {
    date: (d: string | Date, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat(tag, { timeZone: 'Europe/Vilnius', ...o }).format(new Date(d)),
    time: (d: string | Date) => new Intl.DateTimeFormat(tag, { timeZone: 'Europe/Vilnius', hour: '2-digit', minute: '2-digit' }).format(new Date(d)),
    number: (n: number) => new Intl.NumberFormat(tag).format(n),
  };
}
