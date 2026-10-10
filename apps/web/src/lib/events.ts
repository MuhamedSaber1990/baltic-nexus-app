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
