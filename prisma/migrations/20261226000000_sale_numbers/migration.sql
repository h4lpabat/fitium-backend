-- Consecutive sale numbers (shown as V-000001, V-000002...).
--
-- Existing sales are numbered from the oldest to the newest (`id` breaks
-- ties), cancelled ones included. `updated_at` is left untouched.
--
-- New numbers come from `sale_number_counter`, a single row incremented
-- inside the transaction of each sale. Unlike a sequence, a sale that is
-- rolled back gives its number back, so there are no gaps.
--
-- If the counter ever falls behind the sales (partial restore, manual insert)
-- every new sale fails as a duplicate. Repair it with:
--   UPDATE "sale_number_counter"
--   SET "last_number" = (SELECT COALESCE(MAX("sale_number"), 0) FROM "sales");
--
-- `sale_number` is NOT NULL without a default: servers older than this
-- migration cannot register sales after it runs. Deploy both together.

-- AlterTable (ACCESS EXCLUSIVE lock: no sale can be made meanwhile)
ALTER TABLE "sales" ADD COLUMN "sale_number" INTEGER;

UPDATE "sales"
SET "sale_number" = numbered."sale_number"
FROM (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "created_at", "id") AS "sale_number"
  FROM "sales"
) AS numbered
WHERE "sales"."id" = numbered."id";

ALTER TABLE "sales" ALTER COLUMN "sale_number" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "sales_sale_number_key" ON "sales"("sale_number");

-- CreateTable
CREATE TABLE "sale_number_counter" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "last_number" INTEGER NOT NULL,

    CONSTRAINT "sale_number_counter_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sale_number_counter_single_row" CHECK ("id" = 1)
);

INSERT INTO "sale_number_counter" ("id", "last_number")
SELECT 1, COALESCE(MAX("sale_number"), 0) FROM "sales";
