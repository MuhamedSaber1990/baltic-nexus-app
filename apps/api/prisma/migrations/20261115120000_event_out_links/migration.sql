-- Links from an event page to pages on other sites, as evidence for duplicate detection.
ALTER TABLE "Event" ADD COLUMN "outLinks" TEXT[] DEFAULT ARRAY[]::TEXT[];
