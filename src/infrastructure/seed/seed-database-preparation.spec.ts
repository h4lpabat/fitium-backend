import { prepareDatabaseForSeed } from './seed-database-preparation';
import { SeedAbortedError } from './seed-failure';

function fakeDatabase(rowsNow: number) {
  return {
    countRows: jest.fn().mockResolvedValue(rowsNow),
    deleteAllData: jest.fn().mockResolvedValue(undefined),
  };
}

describe('prepareDatabaseForSeed', () => {
  it('deletes everything when the (confirmed) reset found data at the start', async () => {
    const database = fakeDatabase(120);

    await expect(
      prepareDatabaseForSeed({ rowsAtStart: 120, ...database }),
    ).resolves.toBe('DELETED_EXISTING_DATA');
    expect(database.deleteAllData).toHaveBeenCalledTimes(1);
  });

  it('re-checks an initially empty database and continues when it is still empty', async () => {
    const database = fakeDatabase(0);

    await expect(
      prepareDatabaseForSeed({ rowsAtStart: 0, ...database }),
    ).resolves.toBe('VERIFIED_EMPTY');
    expect(database.countRows).toHaveBeenCalledTimes(1);
    expect(database.deleteAllData).not.toHaveBeenCalled();
  });

  it('aborts (without deleting) when data appeared since the first check', async () => {
    const database = fakeDatabase(3);

    await expect(
      prepareDatabaseForSeed({ rowsAtStart: 0, ...database }),
    ).rejects.toBeInstanceOf(SeedAbortedError);
    expect(database.deleteAllData).not.toHaveBeenCalled();
  });
});
