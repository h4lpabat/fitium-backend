-- Solo puede haber UNA caja abierta a la vez (I-02).
--
-- La aplicación comprobaba "¿hay una caja OPEN?" y después insertaba
-- (check-then-insert): dos aperturas concurrentes podían pasar ambas el
-- chequeo. El índice único parcial sobre una expresión constante hace que la
-- base de datos admita como máximo una fila con status = 'OPEN'; la segunda
-- apertura concurrente falla con 23505 (P2002), que la aplicación traduce a
-- 409 CASH_REGISTER_ALREADY_OPEN.
--
-- Prisma no puede expresar este índice en schema.prisma (parcial y sobre una
-- expresión). Al generar futuras migraciones con `prisma migrate dev`, revisa
-- que no aparezca un `DROP INDEX "cash_registers_single_open"`.
--
-- Guarda: si ya existen varias cajas abiertas la migración aborta con un
-- mensaje claro en lugar de fallar con un error genérico de unicidad. Cierra
-- las sobrantes (dejando una sola abierta) y reintenta.
DO $$
DECLARE
  open_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO open_count FROM "cash_registers" WHERE "status" = 'OPEN';

  IF open_count > 1 THEN
    RAISE EXCEPTION
      'No se puede crear cash_registers_single_open: hay % cajas abiertas. Cierra las sobrantes antes de migrar (SELECT id, opened_at FROM cash_registers WHERE status = ''OPEN'' ORDER BY opened_at).',
      open_count;
  END IF;
END $$;

CREATE UNIQUE INDEX "cash_registers_single_open"
ON "cash_registers" ((true))
WHERE "status" = 'OPEN';
