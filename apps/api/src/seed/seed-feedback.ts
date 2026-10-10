import { hashToken, newToken } from '../common/tokens.js';
import { day, type Db, type Personas } from './seed.js';

/** A past native event with checked-in guests and their answers, an upcoming one, and two meetings, for the feedback and investor report pages. */
export async function seedFeedback(prisma: Db, people: Personas) {
  const base = { city: 'Vilnius', country: 'LT', origin: 'NATIVE' as const, status: 'PUBLISHED' as const, publishedAt: day(-20), createdByUserId: people.coordinator.id,
    organizerName: 'Go Vilnius (demo)', topicTags: ['Fundraising and investment'], audienceTags: ['Investors', 'Founders'] };
  const past = await prisma.event.create({ data: { ...base, title: 'Demo Investor Breakfast', summary: 'Fictional demo event: founders meet seed investors over breakfast.',
    startsAt: day(-3, 8, 30), endsAt: day(-3, 10, 30), venueName: 'Vilnius Tech Park', feedbackRequestedAt: day(-3, 11, 30) } });
  const next = await prisma.event.create({ data: { ...base, title: 'Demo Climate Founders Evening', summary: 'Fictional demo event: climate startups present to investors and corporates.',
    startsAt: day(9, 18), endsAt: day(9, 21), venueName: 'Workland Vilnius', capacity: 80 } });
  const guests = [people.investor, people.founder, people.seeker];
  for (const g of guests) await prisma.eventAttendance.create({ data: { eventId: past.id, userId: g.id, status: 'CHECKED_IN', source: 'REGISTRATION', checkedInAt: day(-3, 8, 40) } });
  await prisma.eventAttendance.create({ data: { eventId: next.id, userId: people.investor.id, status: 'REGISTERED', source: 'REGISTRATION' } });

  const answers = [
    { user: people.investor, rating: 5, usefulContacts: 4, comment: 'Well-run, the founders were well prepared.' },
    { user: people.founder, rating: 4, usefulContacts: 2, comment: 'Good investors in the room; the pitch slots were short.' },
    { user: people.seeker, rating: 3, usefulContacts: 1, comment: null },
  ];
  for (const a of answers) await prisma.feedbackRequest.create({ data: { kind: 'EVENT', userId: a.user.id, eventId: past.id, tokenHash: hashToken(newToken()), expiresAt: day(27),
    createdAt: day(-3, 11, 30), respondedAt: day(-3, 15), rating: a.rating, usefulContacts: a.usefulContacts, comment: a.comment } });

  const held = await prisma.meeting.create({ data: { organizerId: people.investor.id, inviteeId: people.founder.id, eventId: past.id, startsAt: day(-3, 10, 30), endsAt: day(-3, 11),
    location: 'Café at Vilnius Tech Park', status: 'ACCEPTED', respondedAt: day(-5), feedbackRequestedAt: day(-3, 11, 30) } });
  await prisma.feedbackRequest.create({ data: { kind: 'MEETING', userId: people.investor.id, meetingId: held.id, tokenHash: hashToken(newToken()), expiresAt: day(27), createdAt: day(-3, 11, 30),
    respondedAt: day(-3, 16), rating: 5, outcome: 'INVESTMENT_TALKS', comment: 'Asked for the data room.' } });
  await prisma.feedbackRequest.create({ data: { kind: 'MEETING', userId: people.founder.id, meetingId: held.id, tokenHash: hashToken(newToken()), expiresAt: day(27), createdAt: day(-3, 11, 30) } });
  await prisma.meeting.create({ data: { organizerId: people.founder.id, inviteeId: people.investor.id, eventId: next.id, startsAt: day(9, 17, 30), endsAt: day(9, 18), mode: 'IN_PERSON',
    location: 'Workland Vilnius lobby', status: 'ACCEPTED', respondedAt: day(-1) } });
}
