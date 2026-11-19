import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { User } from 'src/domain/entities/user.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { Result } from 'src/shared/result';
import { RegisterAdminUseCase } from './register-admin.use-case';
import {
  InMemoryUserRepository,
  OTHER_USER_ID,
  makeRow,
} from './testing/auth-fakes-spec';

const PASSWORD = 'Secreta123!';

class FakePasswordHasher implements PasswordHasher {
  async hash(password: string): Promise<string> {
    return `$2b$10$fakehash:${password}`;
  }

  async compare(): Promise<boolean> {
    return false;
  }
}

const input = {
  name: '  Bruno   Díaz ',
  email: ' Bruno@Example.com ',
  password: PASSWORD,
};

describe('RegisterAdminUseCase: auditoría (logs)', () => {
  let repo: InMemoryUserRepository;
  let hasher: FakePasswordHasher;
  let logger: FakeAppLogger;
  let useCase: RegisterAdminUseCase;

  beforeEach(() => {
    // Usuario existente distinto (ana@example.com) para el caso duplicado.
    repo = new InMemoryUserRepository(makeRow());
    // El repositorio real devuelve el usuario con el id asignado por la BD.
    repo.create = async (user: User) =>
      Result.ok(
        User.fromPersistence({
          ...makeRow({ id: OTHER_USER_ID }),
          name: user.name,
          email: user.email,
          passwordHash: user.passwordHash,
        }),
      );
    hasher = new FakePasswordHasher();
    logger = new FakeAppLogger();
    useCase = new RegisterAdminUseCase(repo, hasher, logger);
  });

  it('logger roto tras crear el usuario: el registro igual responde éxito', async () => {
    logger.breakWith(new Error('logger roto'));

    const result = await useCase.execute(input);

    expect(result.isSuccess()).toBe(true);
    expect(logger.events()).toEqual(['user.admin.registered']);
  });

  it('registro correcto → info user.admin.registered solo con el id del nuevo usuario', async () => {
    const result = await useCase.execute(input);

    expect(result.isSuccess()).toBe(true);
    expect(logger.events()).toEqual(['user.admin.registered']);
    const entry = logger.find('user.admin.registered')!;
    expect(entry.level).toBe('info');
    expect(entry.data).toEqual({ targetUserId: OTHER_USER_ID });

    const serialized = JSON.stringify(logger.entries).toLowerCase();
    expect(serialized).not.toContain('bruno');
    expect(serialized).not.toContain('example.com');
    expect(serialized).not.toContain(PASSWORD.toLowerCase());
    expect(serialized).not.toContain('fakehash');
  });

  it.each([
    [
      'correo ya registrado (lectura previa)',
      () => ({ ...input, email: 'ana@example.com' }),
      () => undefined,
    ],
    [
      'correo duplicado detectado al insertar (carrera)',
      () => input,
      () => {
        repo.create = async () => Result.fail(RepositoryError.duplicate());
      },
    ],
    [
      'contraseña débil (validación)',
      () => ({ ...input, password: 'corta' }),
      () => undefined,
    ],
    [
      'fallo de BD al insertar',
      () => input,
      () => {
        repo.create = async () =>
          Result.fail(RepositoryError.unavailable('BD caída'));
      },
    ],
    [
      'fallo de bcrypt',
      () => input,
      () => {
        hasher.hash = async () => {
          throw new Error('bcrypt caído');
        };
      },
    ],
  ])('%s → sin eventos', async (_label, request, arrange) => {
    arrange();

    const result = await useCase.execute(request());

    expect(result.isFailure()).toBe(true);
    expect(logger.entries).toEqual([]);
  });
});
