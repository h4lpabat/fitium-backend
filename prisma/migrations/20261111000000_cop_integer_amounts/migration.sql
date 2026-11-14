-- Fitium operates in Colombian pesos (COP), which do not use cents.
-- Convert every monetary column to integer pesos, rounding any legacy cents.
ALTER TABLE "products"
ALTER COLUMN "price" TYPE INTEGER USING ROUND("price")::integer;

ALTER TABLE "membership_plans"
ALTER COLUMN "price" TYPE INTEGER USING ROUND("price")::integer;

ALTER TABLE "cash_registers"
ALTER COLUMN "initial_amount" TYPE INTEGER USING ROUND("initial_amount")::integer,
ALTER COLUMN "expected_amount" TYPE INTEGER USING ROUND("expected_amount")::integer,
ALTER COLUMN "counted_amount" TYPE INTEGER USING ROUND("counted_amount")::integer;

ALTER TABLE "sales"
ALTER COLUMN "total" TYPE INTEGER USING ROUND("total")::integer,
ALTER COLUMN "pending_balance" TYPE INTEGER USING ROUND("pending_balance")::integer;

ALTER TABLE "sale_details"
ALTER COLUMN "unit_price" TYPE INTEGER USING ROUND("unit_price")::integer,
ALTER COLUMN "subtotal" TYPE INTEGER USING ROUND("subtotal")::integer;

ALTER TABLE "payments"
ALTER COLUMN "amount" TYPE INTEGER USING ROUND("amount")::integer;
