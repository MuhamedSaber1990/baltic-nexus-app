'use client';
import Link from 'next/link';
import { site } from '@/lib/site';
import { useLocale } from '@/lib/i18n';
import { updatedOn } from './updated';

const COLLECT: [string, string][] = [
  ['You create an account and sign in', 'Your email address and the date you joined. One-time sign-in codes are stored only as a keyed hash and stop working after 10 minutes; the email that carried a code is cleared once sent. Your password is stored only as a salted scrypt hash, never in readable form. We record failed password attempts to lock the account against guessing.'],
  ['You complete your profile', 'Your name, and if you add them: headline, city, country, industry, LinkedIn link, interests and goals, and whether you want to appear in search and on event guest lists. Other users never see your email address.'],
  ['You attend or register for an event', 'That you are going, registered, on the waitlist or checked in, and when; whether you chose to appear on the guest list; and people you bookmarked from guest lists. Other attendees see your name, role, headline, page, interests and goals on the guest list unless you hide yourself there. The organizers of an event created on Baltic Nexus also see your email address, so they can reach registered guests.'],
  ['Someone invites you to an event', 'Your email address, who invited you, and whether you accepted. If you never create an account, the invitation is deleted 30 days after it expires. Access codes are stored only as hashes and record who used them.'],
  ['You connect and send messages', 'Connection requests and their notes, who you are connected with, your messages and files you send, when they were read, notifications, people you blocked, and reports you make. Only the two people in a conversation can read it; admins see a message only when one of them reports it. If a message stays unread for 10 minutes we email the recipient that it arrived, without its text.'],
  ['You arrange meetings and use the calendar', 'Meetings you propose or accept: who, when, where or the call link, your note and the answer. Your private calendar link shows your events and meetings to any app or person that has it; you can replace it on the calendar page at any time.'],
  ["You create or join an organization", "The organization details you enter (name, website, industry, registry facts, revenue history, market research and documents) and, when you ask to join, your job title and message. Organization pages show their members and, to the roles the organization allows, the events its people attend."],
  ["Someone adds an event from a public page", "If the page names an organizer that is not on Baltic Nexus, we create a basic organization page with only its name and website, marked as not claimed. Someone from the organization can claim it, and an admin confirms the claim; to have the page removed, write to us."],
  ["We assess an organization’s trust", "Company facts from the Lithuanian Registry Centre’s open data, from the public company directory rekvizitai.vz.lt (fetched only when an admin asks), and from what the organization or an admin enters with proof. Each value is shown with its source and date, and the score with its reasons is shown on the organization page."],
  ["You come on a visit organized in the visit manager", "Your name, title, organization and, if given, email address; your visit dates, agenda and meetings; travel details the visit team enters, such as flights, hotels and transport; and your survey answer. The agenda is shared with the institutions taking part in the visit (for example a national investment agency or a regional agency) and with you through a private link. Internal notes, costs and tasks are visible only to the visit team."],
  ["You work for a visit team or a partner institution", "Your access level, your institution and the changes you make in the visit manager, which are recorded in an audit log."],
  ["You choose a language or are verified as an investor", "Your language (English or Lithuanian) and, if an admin verifies you as an investor, the date of that verification."],
  ['You apply for a role', 'The role you ask for (Investor, Business, Startup or Entrepreneur), your organization, website and LinkedIn links, your note, and the admin’s decision and any note sent to you.'],
  ['You browse or use the service', 'Your IP address and the pages and actions you request, in short-lived server logs used for security and abuse protection.'],
  ['You use the help assistant or contact support', 'Your questions and the answers, which lookups were used, your ratings, and, if you send a support request, your email address, subject and message. Admins see a conversation when it is attached to a support request, and see questions whose answer was rated not helpful or came without the model, to improve the help articles.'],
  ['You save interests or events', 'The cities, topics and events you choose, and whether you want the weekly digest.'],
  ['You submit or report an event', 'The event details you give, your email address, and any message you add.'],
  ['You post an idea', 'An anonymous card (summary, sector, country, stage, amount, traction, team size, patent status) that Investors and Businesses can see, plus private details (title, description, company, website, contact details, patent number, an optional PDF). Private details are shown to one requester at a time, only after you accept their request and choose which fields to share; you can turn them off again.'],
  ['You request contact about an idea', 'Your name, role, page, headline and note are shown to the idea’s author. We count your requests per day to enforce the limit of three.'],
  ['You give feedback after an event or meeting', 'Your rating, optional comment, how many useful people you met (events) or what came out of it (meetings), and when you answered. Event organizers see only totals and comments without names, and only once at least three people have answered; you can keep your comment from them. The other person in a meeting never sees your answer. Baltic Nexus admins can read every answer.'],
  ['You are an approved Investor', 'Admins can see a report of the events you register for or attend and the meetings you hold on Baltic Nexus (when, where, with whom and at which event), with your feedback ratings, to understand how investors use the Vilnius ecosystem. It is built from the data above, only admins can open it, and every view and download is recorded.'],
];

const BASES: [string, string][] = [
  ['To provide the service you asked for', '(your account, profile, ideas, contact requests, saved events): performance of a contract, GDPR Article 6(1)(b).'],
  ['To check role applications', 'before giving Investor, Business, Startup or Entrepreneur access: our legitimate interest in keeping the community trustworthy, Article 6(1)(f).'],
  ['To send the weekly digest', ': your consent, Article 6(1)(a). Turn it off any time in “For you”.'],
  ['To list public events', ': our legitimate interest in helping the ecosystem find events, Article 6(1)(f). You can object at any time.'],
  ['To ask for and use feedback', ', and to report how investors take part in events: our legitimate interest in improving events and the platform, Article 6(1)(f). Answering is optional, and you can object to the investor report by writing to us.'],
  ['To suggest people worth meeting', 'at events you attend, from the interests, goals, role and industry on your profile: our legitimate interest in helping attendees meet, Article 6(1)(f). Suggestions are computed by a transparent formula; the second opinion from Groq never decides who is shown. Hide yourself from an event’s guest list or turn off discovery to opt out.'],
  ['To answer your questions with the help assistant', 'and handle support requests: performance of a contract, Article 6(1)(b), and our legitimate interest in improving our help, Article 6(1)(f).'],
  ['To keep the service secure', '(logs, rate limits, sign-in attempt records, audit history): our legitimate interest in preventing abuse, Article 6(1)(f).'],
  ["To organize a visit you take part in", ": to carry out the arrangements made with the visit team and our legitimate interest in coordinating the partner institutions, Article 6(1)(b) and (f). Travel details are used only to run the visit."],
  ["To show organization trust scores", ": our legitimate interest in helping members judge whom they deal with, Article 6(1)(f), using public registry data and data organizations provide. Organizations can correct their data or object."],
];

const PROVIDERS: [string, string, string][] = [
  ['Microsoft Azure', 'Server, database, file storage and backups', 'Paris, France (EU)'],
  ['Backblaze', 'Encrypted off-site copy of the nightly backups', 'Amsterdam, Netherlands (EU)'],
  ['Vercel', 'Hosting the website pages', 'Global network; USA-based company'],
  ['Google (Gmail)', 'Sending notification emails', 'Global data centres; USA-based company'],
  ['Groq', 'Second opinions on possible duplicate events and match explanations. It receives only public event details or role and keyword lists (interests, goals, industry), never names, email addresses or profile text.', 'USA'],
  ['Groq (help assistant)', 'Writing the help assistant’s answers. It receives your question, the recent messages of the conversation, matching help articles and, if you are signed in and ask about them, your own events, meetings, notifications or role application. Groq does not use it to train models.', 'USA'],
  ['Cloudflare', 'Domain name system (DNS) only', 'Global'],
];

const KEEP = [
  'Your account and what you create (profile, ideas, messages, meetings, pages): until you delete it or your account. Deleting your account anonymizes it at once, ends all sessions, removes the text and files of messages you sent, your event attendance, bookmarks, notifications, invitations, blocks and calendar link, removes your ideas’ private details, closes your connections and cancels future meetings.',
  'Sign-in sessions: 14 days. One-time sign-in codes: deleted after 24 hours.',
  'Emails we send you: the text is erased after 30 days (sign-in codes right after sending); the record of what was sent and when is deleted after 180 days.',
  'Notifications: deleted 90 days after you read them, and after one year at the latest.',
  'Feedback: unanswered requests are deleted 30 days after the link expires; comments are erased after 24 months, keeping only the rating.',
  'Second opinions from Groq: kept 90 days so the same question isn’t asked twice.',
  'Security and audit records: 24 months. Server logs: rotated automatically and kept only for a short time.',
  "Visits: kept while the visit team needs them for follow-up and reporting. Visitor links stop working when the visit team shares a new version, survey links expire after 30 days, and unanswered surveys are deleted 30 days later. Deleting an account unlinks it from visits.",
  "Organization facts and trust history: kept while the organization page exists.",
  'Help assistant conversations: 90 days after the last message, or earlier if you delete them on your account page. Support requests: 12 months after they are resolved.',
  'Backups: 14 days, then deleted.',
];

export function PrivacyContent() {
  const { t, locale } = useLocale();
  const mail = <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>;
  return (
    <article className="prose">
      <div className="eyebrow">{t('Last updated {date}', { date: updatedOn(locale) })}</div>
      <h1>{t('Privacy notice')}</h1>
      <p>{t('This notice explains what personal data Baltic Nexus processes, why, for how long, and what rights you have. Baltic Nexus is a pilot service run by {controller}, who is responsible for your data (the controller).', { controller: t(site.controller) })} {t('Contact:')} {mail}.</p>

      <h2>{t('What we collect')}</h2>
      <table>
        <thead><tr><th>{t('When')}</th><th>{t('Data')}</th></tr></thead>
        <tbody>{COLLECT.map(([when, data]) => <tr key={when}><td>{t(when)}</td><td>{t(data)}</td></tr>)}</tbody>
      </table>
      <p>{t('Events published from public calendars contain information organizers made public, such as event titles, venues and organizer names. Each listing links to its source.')}</p>

      <h2>{t('Why we use it, and on what legal basis')}</h2>
      <ul>{BASES.map(([what, why]) => <li key={what}><b>{t(what)}</b>{why.startsWith(':') || why.startsWith(',') ? '' : ' '}{t(why)}</li>)}</ul>

      <h2>{t('Who else processes it')}</h2>
      <p>{t('We use these providers to run the service. They process data only on our instructions.')}</p>
      <table>
        <thead><tr><th>{t('Provider')}</th><th>{t('Purpose')}</th><th>{t('Location')}</th></tr></thead>
        <tbody>{PROVIDERS.map(([name, purpose, where]) => <tr key={name}><td>{name}</td><td>{t(purpose)}</td><td>{t(where)}</td></tr>)}</tbody>
      </table>
      <p>{t('Transfers to the USA rely on the EU–US Data Privacy Framework or the European Commission’s standard contractual clauses. We do not sell personal data and do not use advertising or tracking services.')}</p>
      <p>{t('Within the service, information is shared only as described above: investors see a startup’s identity only after it accepts. Approved Investors and Businesses can find your profile (name, headline, city, interests, goals and pages) in people search unless you turn off “Let investors and businesses find me”.')}</p>

      <h2>{t('How long we keep it')}</h2>
      <ul>{KEEP.map((k) => <li key={k}>{t(k)}</li>)}</ul>

      <h2>{t('Your rights')}</h2>
      <p>{t('You can ask to access, correct, delete or receive a copy of your data, restrict its use, or object to it.')} {t('Signed-in users can')} <Link href="/account">{t('download their data and delete their account')}</Link> {t('directly. For anything else, write to')} {mail}{t('; we reply within one month.')}</p>
      <p>{t('You can also complain to the State Data Protection Inspectorate of Lithuania (Valstybinė duomenų apsaugos inspekcija),')} <a href="https://vdai.lrv.lt/en/" target="_blank" rel="noopener noreferrer">vdai.lrv.lt</a>{t(', or to the authority in your own country.')}</p>

      <h2>{t('Cookies')}</h2>
      <p>{t('We use one cookie,')} <code>bn_session</code>{t(', to keep you signed in. It is essential for the service and needs no consent. We use no analytics, advertising or tracking cookies.')}</p>

      <h2>{t('Changes')}</h2>
      <p>{t('If this notice changes in a way that matters, we will say so on this page and, for signed-in users, by email.')}</p>
    </article>
  );
}
