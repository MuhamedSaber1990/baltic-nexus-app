-- CreateTable
CREATE TABLE "HostInvite" (
    "id" TEXT NOT NULL,
    "hostOrganizationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "HostRole" NOT NULL DEFAULT 'COORDINATOR',
    "invitedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),

    CONSTRAINT "HostInvite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HostInvite_email_idx" ON "HostInvite"("email");

-- CreateIndex
CREATE UNIQUE INDEX "HostInvite_hostOrganizationId_email_key" ON "HostInvite"("hostOrganizationId", "email");

-- AddForeignKey
ALTER TABLE "HostInvite" ADD CONSTRAINT "HostInvite_hostOrganizationId_fkey" FOREIGN KEY ("hostOrganizationId") REFERENCES "HostOrganization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
