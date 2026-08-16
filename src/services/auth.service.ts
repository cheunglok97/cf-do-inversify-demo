import { inject, injectable } from 'inversify';
import { TYPES } from '../types';
import { UnauthorizedError } from '../errors';
import type { ILogger } from './logger.service';

/** The authenticated caller, as seen by domain services and handlers. */
export interface Principal {
  subject: string;
  roles: readonly string[];
}

/**
 * Authentication behind a real interface. This is the ONE binding shared by
 * both UserDO and OrderDO (see `bindSharedAuthService` in container.ts) —
 * swap the implementation once and every DO picks it up.
 */
export interface IAuthService {
  /**
   * Validates an `Authorization` header value and returns the principal.
   * Throws `UnauthorizedError` when the header is missing, malformed, or the
   * token is unknown.
   */
  authenticate(authorizationHeader: string | null): Promise<Principal>;
}

/**
 * Demo implementation: a static bearer-token map. No external calls — the
 * interesting part is the seam, not the crypto.
 */
const KNOWN_TOKENS: ReadonlyMap<string, Principal> = new Map([
  ['demo-user-token', { subject: 'user-1', roles: ['user'] }],
  ['demo-admin-token', { subject: 'admin-1', roles: ['user', 'admin'] }],
]);

@injectable()
export class StaticTokenAuthService implements IAuthService {
  constructor(@inject(TYPES.Logger) private readonly logger: ILogger) {}

  async authenticate(authorizationHeader: string | null): Promise<Principal> {
    const match = authorizationHeader?.match(/^Bearer (.+)$/);
    if (!match || match[1] === undefined) {
      this.logger.error('auth rejected: missing or malformed Authorization header');
      throw new UnauthorizedError('missing or malformed Authorization header');
    }
    const principal = KNOWN_TOKENS.get(match[1]);
    if (!principal) {
      this.logger.error('auth rejected: unknown token');
      throw new UnauthorizedError('unknown token');
    }
    return principal;
  }
}
