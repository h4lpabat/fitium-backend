-- El stock de un producto nunca puede ser negativo. La aplicación ya lo
-- garantiza con UPDATE condicionados (stock >= n), pero la base de datos es la
-- última línea de defensa frente a escrituras concurrentes o manuales.
--
-- Guarda: si existen filas con stock negativo la migración aborta con un
-- mensaje claro en lugar de fallar con un error genérico del CHECK. Corrige
-- esos productos (con un movimiento de ajuste que cuadre el libro) y reintenta.
DO $$
DECLARE
  negative_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO negative_count FROM "products" WHERE "stock" < 0;

  IF negative_count > 0 THEN
    RAISE EXCEPTION
      'No se puede crear products_stock_non_negative: % producto(s) con stock negativo. Corrígelos antes de migrar (SELECT id, name, stock FROM products WHERE stock < 0).',
      negative_count;
  END IF;
END $$;

ALTER TABLE "products"
ADD CONSTRAINT "products_stock_non_negative" CHECK ("stock" >= 0);
