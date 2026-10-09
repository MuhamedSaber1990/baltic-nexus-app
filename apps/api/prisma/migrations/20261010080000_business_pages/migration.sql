CREATE TYPE "PageKind" AS ENUM ('COMPANY', 'STARTUP', 'INVESTOR_FIRM');

CREATE TYPE "PageStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

CREATE TYPE "PageRole" AS ENUM ('ADMIN', 'MEMBER');

CREATE TYPE "PageMemberStatus" AS ENUM ('REQUESTED', 'ACTIVE', 'DECLINED', 'REMOVED');

CREATE TABLE "BusinessPage" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "kind" "PageKind" NOT NULL,
    "name" TEXT NOT NULL,
    "website" TEXT,
    "description" TEXT,
    "industry" TEXT,
    "sizeBucket" TEXT,
    "revenueBucket" TEXT,
    "city" TEXT,
    "country" TEXT,
    "status" "PageStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessPage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BusinessMembership" (
    "id" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "PageRole" NOT NULL DEFAULT 'MEMBER',
    "status" "PageMemberStatus" NOT NULL DEFAULT 'REQUESTED',
    "title" TEXT,
    "message" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "BusinessMembership_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BusinessPage_slug_key" ON "BusinessPage"("slug");

CREATE INDEX "BusinessPage_status_kind_idx" ON "BusinessPage"("status", "kind");

CREATE INDEX "BusinessMembership_pageId_status_idx" ON "BusinessMembership"("pageId", "status");

CREATE INDEX "BusinessMembership_userId_status_idx" ON "BusinessMembership"("userId", "status");

ALTER TABLE "BusinessMembership" ADD CONSTRAINT "BusinessMembership_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "BusinessPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BusinessMembership" ADD CONSTRAINT "BusinessMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A person has at most one open request or membership per page.
CREATE UNIQUE INDEX "one_open_membership" ON "BusinessMembership"("pageId", "userId") WHERE "status" IN ('REQUESTED', 'ACTIVE');
-- Fast name search for pages and people (pg_trgm is enabled by the constraints migration).
CREATE INDEX "page_name_trgm" ON "BusinessPage" USING GIN (lower("name") gin_trgm_ops);
CREATE INDEX "user_name_trgm" ON "User" USING GIN (lower("displayName") gin_trgm_ops);
CREATE INDEX "profile_headline_trgm" ON "Profile" USING GIN (lower(coalesce("headline", '')) gin_trgm_ops);
