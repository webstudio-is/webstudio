ALTER TABLE "Domain"
ADD COLUMN "lastStatusCheckAttemptAt" TIMESTAMPTZ(3);

COMMENT ON COLUMN "Domain"."lastStatusCheckAttemptAt" IS
'Time of the last provider status-check attempt, separate from domain state-change time.';
