import { User } from 'src/domain/entities/user.entity';
import { Password } from 'src/domain/value-objects/password.vo';
import { Result } from 'src/shared/result';

export interface SeedAdminRawInput {
  name: string;
  email: string;
  password: string;
  passwordConfirmation: string;
}

export interface SeedAdminInput {
  name: string;
  email: string;
  password: string;
}

export interface SeedAdminInputError {
  field: 'name' | 'email' | 'password' | 'passwordConfirmation';
  message: string;
}

/**
 * Validates the administrator typed in by whoever runs the seed, with the same
 * rules the application applies when registering an administrator (profile
 * normalization and password policy), so the seeded admin can always log in.
 */
export function validateSeedAdminInput(
  input: SeedAdminRawInput,
): Result<SeedAdminInput, SeedAdminInputError> {
  const name = (input.name ?? '').trim().replace(/\s+/g, ' ');
  const email = (input.email ?? '').trim().toLowerCase();

  if (name.length === 0) {
    return Result.fail({ field: 'name', message: 'El nombre es obligatorio.' });
  }

  const profileResult = User.validateProfile({ name, email });
  if (profileResult.isFailure()) {
    const nameOnlyResult = User.validateProfile({
      name,
      email: 'valid@example.com',
    });
    return Result.fail({
      field: nameOnlyResult.isFailure() ? 'name' : 'email',
      message: profileResult.getError().message,
    });
  }

  const passwordResult = Password.create(input.password);
  if (passwordResult.isFailure()) {
    return Result.fail({
      field: 'password',
      message: passwordResult.getError().message,
    });
  }

  if (input.password !== input.passwordConfirmation) {
    return Result.fail({
      field: 'passwordConfirmation',
      message: 'Las contraseñas no coinciden.',
    });
  }

  const profile = profileResult.getValue();

  return Result.ok({
    name: profile.name,
    email: profile.email,
    password: input.password,
  });
}
