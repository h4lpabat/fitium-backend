export enum TokenErrorType {
  TOKEN_INVALID = 'TOKEN_INVALID',
  TOKEN_EXPIRED = 'TOKEN_EXPIRED',
}

export class TokenError extends Error {
  constructor(
    public readonly type: TokenErrorType,
    message: string,
  ) {
    super(message);
    this.name = 'TokenError';
  }
}
