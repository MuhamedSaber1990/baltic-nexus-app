'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { useLocale } from '@/lib/i18n';
import { Empty, Loading } from '@/components/ui';

interface Article { slug: string; title: string; url: string; sections: { heading: string; text: string }[] }

/** An answer as written in the article: paragraphs, and lines that start with "- " as a list. */
function Answer({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n{2,}/).map((block, i) => {
        const lines = block.split('\n');
        return lines.every((l) => l.startsWith('- '))
          ? <ul key={i}>{lines.map((l, j) => <li key={j}>{l.slice(2)}</li>)}</ul>
          : <p key={i}>{block}</p>;
      })}
    </>
  );
}

/** The help articles the assistant answers from, for people who would rather read than ask. */
export function HelpContent() {
  const { t, locale } = useLocale();
  const { data, error } = useApi<Article[]>(`/help?locale=${locale}`);
  return (
    <article className="prose help">
      <div className="eyebrow">{t('Help')}</div>
      <h1>{t('Help articles')}</h1>
      <p>{t('Answers to common questions about Baltic Nexus. The assistant behind the Help button answers from these same articles.')}</p>
      {error ? <Empty>{t('The help articles could not be loaded. Try again in a moment.')}</Empty> : !data ? <Loading /> : (
        <>
          <nav className="help-toc" aria-label={t('Help articles')}>
            {data.map((a) => <a key={a.slug} href={`#${a.slug}`}>{a.title}</a>)}
          </nav>
          {data.map((a) => (
            <section key={a.slug} id={a.slug}>
              <h2>{a.title}</h2>
              {a.sections.map((s, i) => (
                <details key={i} id={`${a.slug}-${i + 1}`}>
                  <summary>{s.heading}</summary>
                  <Answer text={s.text} />
                </details>
              ))}
              <p className="small"><Link href={a.url}>{t('Open this part of the platform')}</Link></p>
            </section>
          ))}
        </>
      )}
    </article>
  );
}
