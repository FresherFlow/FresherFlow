-- Drop tables whose models are referenced by no code.
--
-- Both were verified by scanning apps/, packages/ and scripts/ for
-- `prisma.<delegate>`, typed usages, and relation fields:
--   * CompanyTarget    — ingestion targets reach the API over HTTP, not through
--                        this table; only the `IngestionTarget` types are used.
--   * DomainReputation — `application/trust/domainReputation.ts` is a module that
--                        computes tiers statically; it never reads this table.
-- Neither has a relation, inbound or outbound, so no foreign key is affected.
--
-- NOT APPLIED. Applying this deletes the existing rows.

DROP TABLE "CompanyTarget";
DROP TABLE "DomainReputation";
