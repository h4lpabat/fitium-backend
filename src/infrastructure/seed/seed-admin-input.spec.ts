import { validateSeedAdminInput } from './seed-admin-input';

describe('validateSeedAdminInput', () => {
  const validInput = {
    name: '  Laura   Gómez ',
    email: ' Admin@MiGimnasio.CO ',
    password: 'Gimnasio#2026',
    passwordConfirmation: 'Gimnasio#2026',
  };

  it('normalizes the name and email of a valid administrator', () => {
    const result = validateSeedAdminInput(validInput);

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toEqual({
      name: 'Laura Gómez',
      email: 'admin@migimnasio.co',
      password: 'Gimnasio#2026',
    });
  });

  it('rejects an invalid email', () => {
    const result = validateSeedAdminInput({
      ...validInput,
      email: 'no-es-un-correo',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().field).toBe('email');
  });

  it('rejects a password that the application would not accept', () => {
    const result = validateSeedAdminInput({
      ...validInput,
      password: 'debil',
      passwordConfirmation: 'debil',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().field).toBe('password');
  });

  it('rejects a confirmation that does not match the password', () => {
    const result = validateSeedAdminInput({
      ...validInput,
      passwordConfirmation: 'Gimnasio#2027',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().field).toBe('passwordConfirmation');
  });

  it('rejects an empty name', () => {
    const result = validateSeedAdminInput({ ...validInput, name: '   ' });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().field).toBe('name');
  });
});
