'use client';
import { useSyncExternalStore } from 'react';
import { Icon } from './icon';
import { useLocale } from '@/lib/i18n';
import { THEME_KEY } from '@/lib/theme';

type Theme = 'light' | 'dark';
const CHANGED = 'bn-theme-change';

function current(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === 'light' || set === 'dark') return set;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Re-render when the system setting changes or the button picks a theme. */
function subscribe(onChange: () => void) {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', onChange);
  window.addEventListener(CHANGED, onChange);
  return () => { mq.removeEventListener('change', onChange); window.removeEventListener(CHANGED, onChange); };
}

/** Switches between the light and dark theme. Without a choice the site follows the system setting. */
export function ThemeSwitch() {
  const { t } = useLocale();
  const theme = useSyncExternalStore(subscribe, current, () => null);
  function toggle() {
    const next: Theme = current() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode: the choice lasts for this page only */ }
    window.dispatchEvent(new Event(CHANGED));
  }
  const label = theme === 'dark' ? t('Switch to light theme') : t('Switch to dark theme');
  return (
    <button type="button" className="iconbtn" onClick={toggle} aria-label={label} title={label}>
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
    </button>
  );
}
