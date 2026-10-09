import type { EventItem } from '@/components/event-card';

export type EventDetail = EventItem & {
  redirectTo?: string; restricted?: boolean; lastCheckedAt: string; status: string; origin: 'NATIVE' | 'EXTERNAL'; visibility: 'PUBLIC' | 'PRIVATE';
  capacity: number | null; cancelledAt: string | null; address: string | null; waitlistEnabled: boolean; registrationClosesAt: string | null;
  guestListVisibility: 'ATTENDEES' | 'ORGANIZER_ONLY'; organizerPage: { slug: string; name: string } | null;
  attendance: { going: number; registered: number; waitlisted: number; checkedIn: number };
  mine: { status: 'GOING' | 'REGISTERED' | 'WAITLISTED' | 'CHECKED_IN'; listed: boolean } | null;
  invited: boolean; isOrganizer: boolean;
  sources: { name: string; type: string; url: string | null; attribution: string | null }[];
};

/** "Add to Google Calendar" link; other calendars use the .ics download. */
export function googleCalendarUrl(e: Pick<EventItem, 'title' | 'startsAt' | 'endsAt' | 'venueName' | 'city' | 'summary'>, link: string) {
  const fmt = (d: string) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = e.endsAt ?? new Date(new Date(e.startsAt).getTime() + 2 * 3600_000).toISOString();
  const q = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: `${fmt(e.startsAt)}/${fmt(end)}`,
    location: [e.venueName, e.city].filter(Boolean).join(', '), details: `${e.summary ?? ''}\n\n${link}`.trim() });
  return `https://calendar.google.com/calendar/render?${q}`;
}
