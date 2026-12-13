/** A deliberate stop of the seed: only its (Spanish) message is shown. */
export class SeedAbortedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SeedAbortedError';
  }
}

export const USER_CANCELLED_MESSAGE = 'Cancelado por el usuario.';

export interface SeedFailureDescription {
  message: string;
  shouldPrintDetails: boolean;
}

/** readline/promises rejects a pending question with an AbortError. */
function isPromptAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as Error & { code?: unknown }).code;
  return error.name === 'AbortError' || code === 'ABORT_ERR';
}

export function toSeedAbortedErrorIfPromptAborted(error: unknown): unknown {
  return isPromptAbortError(error)
    ? new SeedAbortedError(USER_CANCELLED_MESSAGE)
    : error;
}

/**
 * Chooses what to tell the person running the seed when it stops. The
 * "nothing was saved" promise only holds while the transaction has not
 * committed yet.
 */
export function describeSeedFailure(
  error: unknown,
  hasCommitted: boolean,
): SeedFailureDescription {
  const mapped = toSeedAbortedErrorIfPromptAborted(error);
  if (mapped instanceof SeedAbortedError) {
    return { message: mapped.message, shouldPrintDetails: false };
  }
  return {
    message: hasCommitted
      ? 'Error inesperado después de guardar: los datos del gimnasio de prueba SÍ quedaron guardados.'
      : 'Error inesperado. No se guardó nada (todo o nada).',
    shouldPrintDetails: true,
  };
}
