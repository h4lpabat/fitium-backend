-- Índices para los flujos de venta, caja y membresías (auditoría I3).
--
-- Hasta ahora solo existían las PK y los índices únicos: el cierre y el
-- resumen de caja, los listados de ventas/membresías, la expiración de
-- membresías y la anulación hacían recorridos completos de tabla.
--
-- Los nombres coinciden con los `@@index(..., map: "...")` de schema.prisma
-- (convención de Prisma `<tabla>_<columnas>_idx`), así `prisma migrate diff`
-- no propone recrearlos.
--
-- `IF NOT EXISTS`: la migración se puede aplicar aunque alguno ya se hubiera
-- creado a mano. Sin `CONCURRENTLY` (no se permite dentro de la transacción de
-- la migración): cada CREATE INDEX bloquea las escrituras de su tabla mientras
-- se construye, así que conviene aplicarla fuera del horario de atención.

-- payments: cierre y resumen de caja; pagos de una venta.
CREATE INDEX IF NOT EXISTS "payments_cash_register_id_idx" ON "payments"("cash_register_id");
CREATE INDEX IF NOT EXISTS "payments_sale_id_idx" ON "payments"("sale_id");

-- sales: ventas de una caja, listado por fecha, ventas de un cliente.
CREATE INDEX IF NOT EXISTS "sales_cash_register_id_idx" ON "sales"("cash_register_id");
CREATE INDEX IF NOT EXISTS "sales_created_at_idx" ON "sales"("created_at");
CREATE INDEX IF NOT EXISTS "sales_customer_id_idx" ON "sales"("customer_id");

-- sale_details: líneas de una venta.
CREATE INDEX IF NOT EXISTS "sale_details_sale_id_idx" ON "sale_details"("sale_id");

-- memberships: membresías de un cliente por estado, expiración de vencidas,
-- membresías de una venta (anulación).
CREATE INDEX IF NOT EXISTS "memberships_customer_id_status_idx" ON "memberships"("customer_id", "status");
CREATE INDEX IF NOT EXISTS "memberships_status_end_date_idx" ON "memberships"("status", "end_date");
CREATE INDEX IF NOT EXISTS "memberships_sale_id_idx" ON "memberships"("sale_id");

-- inventory_movements: movimientos de un producto, listado por fecha.
CREATE INDEX IF NOT EXISTS "inventory_movements_product_id_idx" ON "inventory_movements"("product_id");
CREATE INDEX IF NOT EXISTS "inventory_movements_created_at_idx" ON "inventory_movements"("created_at");
