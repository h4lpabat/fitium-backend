-- Idempotency keys for POST /sales/cash, POST /sales/installments and
-- POST /payments (header `Idempotency-Key`).
--
-- A client that retries after a timeout or a dropped connection sends the
-- same key; the server returns the sale/payment already stored under it
-- instead of creating a duplicate.
--
-- Nullable column, no backfill: existing rows (and requests without the
-- header) keep NULL. A UNIQUE index allows any number of NULLs in
-- PostgreSQL, so it is safe on existing data. The index names match the
-- ones Prisma derives from `@unique` (`<table>_<column>_key`), so
-- `prisma migrate diff` does not propose recreating them.
--
-- Without `CONCURRENTLY` (not allowed inside the migration transaction):
-- each CREATE INDEX blocks writes on its table while it is built.

-- sales
ALTER TABLE "sales" ADD COLUMN "idempotency_key" UUID;
CREATE UNIQUE INDEX "sales_idempotency_key_key" ON "sales"("idempotency_key");

-- payments
ALTER TABLE "payments" ADD COLUMN "idempotency_key" UUID;
CREATE UNIQUE INDEX "payments_idempotency_key_key" ON "payments"("idempotency_key");
