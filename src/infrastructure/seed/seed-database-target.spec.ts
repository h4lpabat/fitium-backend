import { resolveSeedDatabaseTarget } from './seed-database-target';

describe('resolveSeedDatabaseTarget', () => {
  it.each([
    ['localhost', 'postgresql://fitium:s3cret@localhost:5432/fitium_dev'],
    ['127.0.0.1', 'postgresql://fitium:s3cret@127.0.0.1:5432/fitium_dev'],
    ['::1', 'postgresql://fitium:s3cret@[::1]:5432/fitium_dev'],
    ['upper case localhost', 'postgres://fitium:s3cret@LOCALHOST/fitium_dev'],
  ])('accepts a local database (%s)', (_label, databaseUrl) => {
    const result = resolveSeedDatabaseTarget(databaseUrl, undefined);

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().database).toBe('fitium_dev');
    expect(result.getValue().isRemote).toBe(false);
  });

  it('describes the host, port and database without the password', () => {
    const result = resolveSeedDatabaseTarget(
      'postgresql://fitium:s3cret@localhost:5432/fitium_dev?schema=public',
      undefined,
    );

    const target = result.getValue();
    expect(target.host).toBe('localhost');
    expect(target.description).toContain('fitium_dev');
    expect(target.description).toContain('localhost:5432');
    expect(target.description).not.toContain('s3cret');
    expect(target.description).not.toContain('fitium:');
  });

  it('refuses a remote host unless remote databases are explicitly allowed', () => {
    const remoteUrl = 'postgresql://admin:s3cret@db.prod.example.com:5432/gym';

    const result = resolveSeedDatabaseTarget(remoteUrl, undefined);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('REMOTE_DATABASE_NOT_ALLOWED');
    expect(result.getError().message).toContain('db.prod.example.com');
    expect(result.getError().message).toContain('SEED_ALLOW_REMOTE_DATABASE');
    expect(result.getError().message).not.toContain('s3cret');
  });

  it.each(['false', 'TRUE', '1', 'yes', ''])(
    'only treats the exact value "true" as permission (got "%s")',
    (flag) => {
      const result = resolveSeedDatabaseTarget(
        'postgresql://admin:s3cret@10.0.0.8:5432/gym',
        flag,
      );

      expect(result.isFailure()).toBe(true);
    },
  );

  it('accepts a remote host when SEED_ALLOW_REMOTE_DATABASE is "true"', () => {
    const result = resolveSeedDatabaseTarget(
      'postgresql://admin:s3cret@db.staging.example.com:5432/gym',
      'true',
    );

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().isRemote).toBe(true);
    expect(result.getValue().description).toContain('db.staging.example.com');
  });

  it('uses the host query parameter, which overrides the URL host', () => {
    const result = resolveSeedDatabaseTarget(
      'postgresql://admin:s3cret@localhost/gym?host=db.prod.example.com',
      undefined,
    );

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('REMOTE_DATABASE_NOT_ALLOWED');
  });

  it('treats a unix socket directory as local', () => {
    const result = resolveSeedDatabaseTarget(
      'postgresql:///gym?host=/var/run/postgresql',
      undefined,
    );

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().isRemote).toBe(false);
  });

  it('does not treat a lookalike host as local', () => {
    const result = resolveSeedDatabaseTarget(
      'postgresql://admin:s3cret@localhost.attacker.example:5432/gym',
      undefined,
    );

    expect(result.isFailure()).toBe(true);
  });

  it.each([
    ['missing', undefined],
    ['empty', '   '],
  ])('rejects a %s DATABASE_URL', (_label, databaseUrl) => {
    const result = resolveSeedDatabaseTarget(databaseUrl, undefined);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('DATABASE_URL_MISSING');
  });

  it('rejects a URL that cannot be parsed without echoing it', () => {
    const result = resolveSeedDatabaseTarget('not a url s3cret', undefined);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('DATABASE_URL_INVALID');
    expect(result.getError().message).not.toContain('s3cret');
  });

  it('rejects a URL that is not a PostgreSQL connection', () => {
    const result = resolveSeedDatabaseTarget(
      'mysql://root:s3cret@localhost/gym',
      undefined,
    );

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('DATABASE_URL_INVALID');
  });

  it('rejects a URL without a database name', () => {
    const result = resolveSeedDatabaseTarget(
      'postgresql://admin:s3cret@localhost:5432/',
      undefined,
    );

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('DATABASE_URL_INVALID');
  });

  it('rejects a URL that repeats the host parameter (the driver uses the last one)', () => {
    const result = resolveSeedDatabaseTarget(
      'postgresql://u:s3cret@localhost/gym?host=localhost&host=prod.example.com',
      undefined,
    );

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('DATABASE_URL_INVALID');
    expect(result.getError().message).not.toContain('s3cret');
  });

  it('uses PGHOST when the URL has no host, as the driver does', () => {
    const result = resolveSeedDatabaseTarget(
      'postgresql:///gym',
      undefined,
      'prod.example.com',
    );

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('REMOTE_DATABASE_NOT_ALLOWED');
  });

  it('still treats a URL without host as local when PGHOST is not set', () => {
    const result = resolveSeedDatabaseTarget(
      'postgresql:///gym',
      undefined,
      undefined,
    );

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().host).toBe('localhost');
  });
});
