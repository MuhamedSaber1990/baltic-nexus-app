export const OUTCOMES: Record<string, string> = {
  NONE: 'Nothing concrete yet', FOLLOW_UP_MEETING: 'We’ll meet again', PARTNERSHIP: 'Talking about working together', INVESTMENT_TALKS: 'Investment talks', HIRING: 'Hiring or a job', OTHER: 'Something else',
};
export interface FeedbackItem {
  id: string; kind: 'EVENT' | 'MEETING'; expiresAt: string; respondedAt: string | null; expired: boolean;
  subject: { title: string; startsAt: string; venueName: string | null };
  answer: { rating: number; comment: string | null; shareWithOrganizer: boolean; usefulContacts: number | null; outcome: string | null } | null;
}
