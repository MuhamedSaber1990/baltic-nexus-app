import Link from 'next/link';
import { site } from '@/lib/site';

export const metadata = { title: 'Privacy notice · Baltic Nexus' };

export default function Privacy() {
  const mail = <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>;
  return (
    <article className="prose">
      <div className="eyebrow">Last updated {site.updated}</div>
      <h1>Privacy notice</h1>
      <p>This notice explains what personal data Baltic Nexus processes, why, for how long, and what rights you have. Baltic Nexus is a pilot service run by {site.controller}, who is responsible for your data (the controller). Contact: {mail}.</p>

      <h2>What we collect</h2>
      <table>
        <thead><tr><th>When</th><th>Data</th></tr></thead>
        <tbody>
          <tr><td>You create an account and sign in</td><td>Your email address and the date you joined. One-time sign-in codes are stored only as a keyed hash and stop working after 10 minutes; the email that carried a code is cleared once sent. Your password is stored only as a salted scrypt hash, never in readable form. We record failed password attempts to lock the account against guessing.</td></tr>
          <tr><td>You complete your profile</td><td>Your name, and if you add them: headline, city, country, industry, LinkedIn link, interests and goals, and whether you want to appear in search and on event guest lists. Other users never see your email address.</td></tr>
          <tr><td>You attend or register for an event</td><td>That you are going, registered, on the waitlist or checked in, and when; whether you chose to appear on the guest list; and people you bookmarked from guest lists. Other attendees see your name, role, headline, page, interests and goals on the guest list unless you hide yourself there. The organizers of an event created on Baltic Nexus also see your email address, so they can reach registered guests.</td></tr>
          <tr><td>Someone invites you to an event</td><td>Your email address, who invited you, and whether you accepted. If you never create an account, the invitation is deleted 30 days after it expires. Access codes are stored only as hashes and record who used them.</td></tr>
          <tr><td>You connect and send messages</td><td>Connection requests and their notes, who you are connected with, your messages and files you send, when they were read, notifications, people you blocked, and reports you make. Only the two people in a conversation can read it; admins see a message only when one of them reports it. If a message stays unread for 10 minutes we email the recipient that it arrived, without its text.</td></tr>
          <tr><td>You arrange meetings and use the calendar</td><td>Meetings you propose or accept: who, when, where or the call link, your note and the answer. Your private calendar link shows your events and meetings to any app or person that has it; you can replace it on the calendar page at any time.</td></tr>
          <tr><td>You create or join a Business Page</td><td>The page details you enter (name, website, industry, size and revenue bands, city). When you ask to join a page: your job title and message, which the page’s admins see, and their decision.</td></tr>
          <tr><td>You apply for a role</td><td>The role you ask for (Investor, Business, Startup or Entrepreneur), your organization, website and LinkedIn links, your note, and the admin’s decision and any note sent to you.</td></tr>
          <tr><td>You browse or use the service</td><td>Your IP address and the pages and actions you request, in short-lived server logs used for security and abuse protection.</td></tr>
          <tr><td>You save interests or events</td><td>The cities, topics and events you choose, and whether you want the weekly digest.</td></tr>
          <tr><td>You submit or report an event</td><td>The event details you give, your email address, and any message you add.</td></tr>
          <tr><td>You post an idea</td><td>An anonymous card (summary, sector, country, stage, amount, traction, team size, patent status) that Investors and Businesses can see, plus private details (title, description, company, website, contact details, patent number, an optional PDF). Private details are shown to one requester at a time, only after you accept their request and choose which fields to share; you can turn them off again.</td></tr>
          <tr><td>You request contact about an idea</td><td>Your name, role, page, headline and note are shown to the idea’s author. We count your requests per day to enforce the limit of three.</td></tr>
          <tr><td>You give feedback after an event or meeting</td><td>Your rating, optional comment, how many useful people you met (events) or what came out of it (meetings), and when you answered. Event organizers see only totals and comments without names, and only once at least three people have answered; you can keep your comment from them. The other person in a meeting never sees your answer. Baltic Nexus admins can read every answer.</td></tr>
          <tr><td>You are an approved Investor</td><td>Admins can see a report of the events you register for or attend and the meetings you hold on Baltic Nexus (when, where, with whom and at which event), with your feedback ratings, to understand how investors use the Vilnius ecosystem. It is built from the data above, only admins can open it, and every view and download is recorded.</td></tr>
        </tbody>
      </table>
      <p>Events published from public calendars contain information organizers made public, such as event titles, venues and organizer names. Each listing links to its source.</p>

      <h2>Why we use it, and on what legal basis</h2>
      <ul>
        <li><b>To provide the service you asked for</b> (your account, profile, ideas, contact requests, saved events): performance of a contract, GDPR Article 6(1)(b).</li>
        <li><b>To check role applications</b> before giving Investor, Business, Startup or Entrepreneur access: our legitimate interest in keeping the community trustworthy, Article 6(1)(f).</li>
        <li><b>To send the weekly digest</b>: your consent, Article 6(1)(a). Turn it off any time in “For you”.</li>
        <li><b>To list public events</b>: our legitimate interest in helping the ecosystem find events, Article 6(1)(f). You can object at any time.</li>
        <li><b>To ask for and use feedback</b>, and to report how investors take part in Vilnius events: our legitimate interest in improving events and the platform, Article 6(1)(f). Answering is optional, and you can object to the investor report by writing to us.</li>
        <li><b>To suggest people worth meeting</b> at events you attend, from the interests, goals, role and industry on your profile: our legitimate interest in helping attendees meet, Article 6(1)(f). Suggestions are computed by a transparent formula; the second opinion from Groq never decides who is shown. Hide yourself from an event’s guest list or turn off discovery to opt out.</li>
        <li><b>To keep the service secure</b> (logs, rate limits, sign-in attempt records, audit history): our legitimate interest in preventing abuse, Article 6(1)(f).</li>
      </ul>

      <h2>Who else processes it</h2>
      <p>We use these providers to run the service. They process data only on our instructions.</p>
      <table>
        <thead><tr><th>Provider</th><th>Purpose</th><th>Location</th></tr></thead>
        <tbody>
          <tr><td>Microsoft Azure</td><td>Server, database, file storage and backups</td><td>Paris, France (EU)</td></tr>
          <tr><td>Backblaze</td><td>Encrypted off-site copy of the nightly backups</td><td>Amsterdam, Netherlands (EU)</td></tr>
          <tr><td>Vercel</td><td>Hosting the website pages</td><td>Global network; USA-based company</td></tr>
          <tr><td>Google (Gmail)</td><td>Sending notification emails</td><td>Global data centres; USA-based company</td></tr>
          <tr><td>Groq</td><td>Second opinions on possible duplicate events and match explanations. It receives only public event details or role and keyword lists (interests, goals, industry), never names, email addresses or profile text.</td><td>USA</td></tr>
          <tr><td>Cloudflare</td><td>Domain name system (DNS) only</td><td>Global</td></tr>
        </tbody>
      </table>
      <p>Transfers to the USA rely on the EU–US Data Privacy Framework or the European Commission’s standard contractual clauses. We do not sell personal data and do not use advertising or tracking services.</p>
      <p>Within the service, information is shared only as described above: investors see a startup’s identity only after it accepts. Approved Investors and Businesses can find your profile (name, headline, city, interests, goals and pages) in people search unless you turn off “Let investors and businesses find me”.</p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Your account and what you create (profile, ideas, messages, meetings, pages): until you delete it or your account. Deleting your account anonymizes it at once, ends all sessions, removes the text and files of messages you sent, your event attendance, bookmarks, notifications, invitations, blocks and calendar link, removes your ideas’ private details, closes your connections and cancels future meetings.</li>
        <li>Sign-in sessions: 14 days. One-time sign-in codes: deleted after 24 hours.</li>
        <li>Emails we send you: the text is erased after 30 days (sign-in codes right after sending); the record of what was sent and when is deleted after 180 days.</li>
        <li>Notifications: deleted 90 days after you read them, and after one year at the latest.</li>
        <li>Feedback: unanswered requests are deleted 30 days after the link expires; comments are erased after 24 months, keeping only the rating.</li>
        <li>Second opinions from Groq: kept 90 days so the same question isn’t asked twice.</li>
        <li>Security and audit records: 24 months. Server logs: rotated automatically and kept only for a short time.</li>
        <li>Backups: 14 days, then deleted.</li>
      </ul>

      <h2>Your rights</h2>
      <p>You can ask to access, correct, delete or receive a copy of your data, restrict its use, or object to it. Signed-in users can <Link href="/account">download their data and delete their account</Link> directly. For anything else, write to {mail}; we reply within one month.</p>
      <p>You can also complain to the State Data Protection Inspectorate of Lithuania (Valstybinė duomenų apsaugos inspekcija), <a href="https://vdai.lrv.lt/en/" target="_blank" rel="noopener noreferrer">vdai.lrv.lt</a>, or to the authority in your own country.</p>

      <h2>Cookies</h2>
      <p>We use one cookie, <code>bn_session</code>, to keep you signed in. It is essential for the service and needs no consent. We use no analytics, advertising or tracking cookies.</p>

      <h2>Changes</h2>
      <p>If this notice changes in a way that matters, we will say so on this page and, for signed-in users, by email.</p>
    </article>
  );
}
