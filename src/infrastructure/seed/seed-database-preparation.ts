import { SeedAbortedError } from './seed-failure';

export type SeedDatabasePreparation =
  'DELETED_EXISTING_DATA' | 'VERIFIED_EMPTY';

export interface SeedDatabasePreparationOptions {
  /** Rows counted before asking anything (outside the transaction). */
  rowsAtStart: number;
  /** Both callbacks must run inside the seed transaction. */
  countRows: () => Promise<number>;
  deleteAllData: () => Promise<void>;
}

/**
 * Runs inside the seed transaction, before inserting:
 * - If data existed at the start, the reset was already confirmed: delete it.
 * - Otherwise nothing was confirmed for deletion, so re-check the database is
 *   still empty and stop if someone added data in the meantime.
 *
 * Throwing (instead of returning a Result) is deliberate: it is what makes the
 * surrounding transaction roll back.
 */
export async function prepareDatabaseForSeed(
  options: SeedDatabasePreparationOptions,
): Promise<SeedDatabasePreparation> {
  if (options.rowsAtStart > 0) {
    await options.deleteAllData();
    return 'DELETED_EXISTING_DATA';
  }

  const rowsNow = await options.countRows();
  if (rowsNow > 0) {
    throw new SeedAbortedError(
      'Alguien guardó información en la base de datos mientras se preparaba el gimnasio de prueba, así que no se tocó nada.\n' +
        '  Si quieres BORRAR TODO y crear el gimnasio de prueba, ejecuta: pnpm seed --reset',
    );
  }
  return 'VERIFIED_EMPTY';
}
