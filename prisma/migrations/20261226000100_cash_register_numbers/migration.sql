-- Consecutive cash register numbers (shown as C-0001, C-0002...).
--
-- Existing registers are numbered from the oldest opening to the newest
-- (`id` breaks ties). `updated_at` is left untouched.
--
-- New registers take MAX + 1. No counter is needed: only one register can be
-- open at a time (`cash_registers_single_open`), so two simultaneous openings
-- already end with one of them rejected, and registers are never deleted.
--
-- `register_number` is NOT NULL without a default: servers older than this
-- migration cannot open registers after it runs. Deploy both together.

-- AlterTable
ALTER TABLE "cash_registers" ADD COLUMN "register_number" INTEGER;

UPDATE "cash_registers"
SET "register_number" = numbered."register_number"
FROM (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "opened_at", "id") AS "register_number"
  FROM "cash_registers"
) AS numbered
WHERE "cash_registers"."id" = numbered."id";

ALTER TABLE "cash_registers" ALTER COLUMN "register_number" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "cash_registers_register_number_key" ON "cash_registers"("register_number");
