-- Indexes for the dashboard aggregate queries.
--
-- WARNING: runs NON-CONCURRENTLY. Prisma wraps each migration in a transaction
-- and `CREATE INDEX CONCURRENTLY` is not allowed inside one, so every
-- CREATE INDEX below takes a lock that BLOCKS WRITES on its table while the
-- index is built. Apply it OFF-HOURS (outside the gym's opening hours).
--
-- The dashboard filters by date (payments, customers, memberships) and by
-- stock (products). Without these indexes each KPI scans the whole table and
-- the cost grows with the sales history.
--
-- Names match the `@@index(..., map: "...")` entries in schema.prisma
-- (Prisma convention `<table>_<columns>_idx`), so `prisma migrate diff`
-- does not propose recreating them.
--
-- `IF NOT EXISTS`: safe to apply even if some index already exists.
--
-- Not included on purpose: an index on sale_details(product_id). The product
-- and category rankings filter by sales.created_at (sales_created_at_idx) and
-- reach sale_details through sale_id (sale_details_sale_id_idx), so it would
-- only cost write time.

-- Payments by date (money received, revenue series, payments by method).
CREATE INDEX IF NOT EXISTS "payments_created_at_idx" ON "payments"("created_at");

-- New customers by date.
CREATE INDEX IF NOT EXISTS "customers_created_at_idx" ON "customers"("created_at");

-- Out-of-stock and low-stock active products.
CREATE INDEX IF NOT EXISTS "products_active_stock_idx" ON "products"("is_active", "stock");

-- New memberships by date.
CREATE INDEX IF NOT EXISTS "memberships_created_at_idx" ON "memberships"("created_at");
