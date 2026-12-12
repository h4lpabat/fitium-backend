-- Índices para las consultas agregadas del dashboard.
--
-- El dashboard filtra por fecha (pagos y clientes), por stock (productos) y
-- agrupa líneas de venta por producto. Sin estos índices cada KPI recorre la
-- tabla completa, y el costo crece con el historial de ventas.
--
-- Los nombres coinciden con los `@@index(..., map: "...")` de schema.prisma
-- (convención de Prisma `<tabla>_<columnas>_idx`), así `prisma migrate diff`
-- no propone recrearlos.
--
-- `IF NOT EXISTS`: la migración se puede aplicar aunque algún índice ya
-- existiera. Sin `CONCURRENTLY` (no se permite dentro de la transacción de la
-- migración): cada CREATE INDEX bloquea las escrituras de su tabla mientras se
-- construye, así que conviene aplicarla fuera del horario de atención.

-- Pagos por fecha (dinero cobrado, serie de ingresos, pagos por método).
CREATE INDEX IF NOT EXISTS "payments_created_at_idx" ON "payments"("created_at");

-- Clientes nuevos por fecha.
CREATE INDEX IF NOT EXISTS "customers_created_at_idx" ON "customers"("created_at");

-- Agotados y stock bajo de productos activos.
CREATE INDEX IF NOT EXISTS "products_active_stock_idx" ON "products"("is_active", "stock");

-- Ranking de productos vendidos (agrupa por product_id).
CREATE INDEX IF NOT EXISTS "sale_details_product_id_idx" ON "sale_details"("product_id");

-- Membresías nuevas por fecha.
CREATE INDEX IF NOT EXISTS "memberships_created_at_idx" ON "memberships"("created_at");
