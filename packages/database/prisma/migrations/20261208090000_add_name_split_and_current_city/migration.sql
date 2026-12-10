-- Split the account display name into first/last (fullName stays as the
-- composed display value for existing consumers) and add the candidate's
-- current city, which is where they live now — distinct from preferredCities
-- (where they want to work).
--
-- Backfill derives first/last from the existing single-field fullName. This
-- is a one-time storage split of data already collected as one field; the
-- MCP/API writers take firstName and lastName as separate inputs from here on.
--
-- NOT APPLIED by the authoring agent. Applying needs explicit approval:
--   pnpm db:generate  (done in the authoring worktree)
--   then a reviewed `prisma migrate deploy` on the target database.

ALTER TABLE "User" ADD COLUMN "firstName" TEXT;
ALTER TABLE "User" ADD COLUMN "lastName" TEXT;

UPDATE "User"
SET
    "firstName" = CASE
        WHEN "fullName" IS NULL OR trim("fullName") = '' THEN NULL
        ELSE split_part(trim("fullName"), ' ', 1)
    END,
    "lastName" = CASE
        WHEN "fullName" IS NULL OR trim("fullName") = '' THEN NULL
        WHEN position(' ' IN trim("fullName")) = 0 THEN NULL
        ELSE nullif(trim(substring(trim("fullName") FROM position(' ' IN trim("fullName")) + 1)), '')
    END
WHERE "fullName" IS NOT NULL AND trim("fullName") <> '';

ALTER TABLE "Profile" ADD COLUMN "currentCity" TEXT;