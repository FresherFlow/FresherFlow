-- Add the venue PIN code to walk-in drive details. Nullable and additive:
-- existing rows keep NULL until a write path derives it from the address.
-- Apply through the normal migration pipeline.

ALTER TABLE "DriveDetails" ADD COLUMN "pincode" TEXT;

CREATE INDEX "DriveDetails_pincode_idx" ON "DriveDetails"("pincode");
