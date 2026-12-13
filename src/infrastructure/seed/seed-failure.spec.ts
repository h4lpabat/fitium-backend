import {
  SeedAbortedError,
  USER_CANCELLED_MESSAGE,
  describeSeedFailure,
  toSeedAbortedErrorIfPromptAborted,
} from './seed-failure';

function promptAbortError(): Error {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  Object.assign(error, { code: 'ABORT_ERR' });
  return error;
}

describe('toSeedAbortedErrorIfPromptAborted', () => {
  it('turns a readline AbortError into a user cancellation', () => {
    const mapped = toSeedAbortedErrorIfPromptAborted(promptAbortError());

    expect(mapped).toBeInstanceOf(SeedAbortedError);
    expect((mapped as Error).message).toBe(USER_CANCELLED_MESSAGE);
    expect(USER_CANCELLED_MESSAGE).toBe('Cancelado por el usuario.');
  });

  it('leaves any other error untouched', () => {
    const original = new Error('boom');

    expect(toSeedAbortedErrorIfPromptAborted(original)).toBe(original);
  });
});

describe('describeSeedFailure', () => {
  it('shows only the message of a deliberate abort', () => {
    const failure = describeSeedFailure(
      new SeedAbortedError('No se confirmó. No se borró nada.'),
      false,
    );

    expect(failure).toEqual({
      message: 'No se confirmó. No se borró nada.',
      shouldPrintDetails: false,
    });
  });

  it('treats a prompt AbortError as a cancellation without a stack trace', () => {
    expect(describeSeedFailure(promptAbortError(), false)).toEqual({
      message: USER_CANCELLED_MESSAGE,
      shouldPrintDetails: false,
    });
  });

  it('says nothing was saved when an unexpected error happens before the commit', () => {
    const failure = describeSeedFailure(new Error('connection lost'), false);

    expect(failure.message).toContain('No se guardó nada');
    expect(failure.shouldPrintDetails).toBe(true);
  });

  it('does not claim nothing was saved when the data was already committed', () => {
    const failure = describeSeedFailure(new Error('disconnect failed'), true);

    expect(failure.message).not.toContain('No se guardó nada');
    expect(failure.message).toContain('SÍ quedaron guardados');
    expect(failure.shouldPrintDetails).toBe(true);
  });
});
