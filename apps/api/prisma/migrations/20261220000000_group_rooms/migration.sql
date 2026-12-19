ALTER TABLE "Session" ADD COLUMN "name" TEXT,
ADD COLUMN "inviteCode" TEXT,
ADD COLUMN "creatorId" UUID,
ADD COLUMN "maxParticipants" INTEGER NOT NULL DEFAULT 8;
CREATE UNIQUE INDEX "Session_inviteCode_key" ON "Session"("inviteCode");
