-- Events whose source gives a date but no time. Existing rows had a time, so they default to false.
ALTER TABLE "Event" ADD COLUMN "allDay" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RawEventRecord" ADD COLUMN "allDay" BOOLEAN NOT NULL DEFAULT false;
