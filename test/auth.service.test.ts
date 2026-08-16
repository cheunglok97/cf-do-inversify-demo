import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Container } from 'inversify';
import { TYPES } from '../src/types';
import { StaticTokenAuthService, type IAuthService } from '../src/services/auth.service';
import { UnauthorizedError } from '../src/errors';
import type { ILogger } from '../src/services/logger.service';

describe('StaticTokenAuthService (mocked logger via container)', () => {
  let container: Container;
  let logger: ILogger;

  beforeEach(() => {
    logger = { info: vi.fn(), error: vi.fn() };
    container = new Container();
    container.bind<ILogger>(TYPES.Logger).toConstantValue(logger);
    container.bind<IAuthService>(TYPES.AuthService).to(StaticTokenAuthService);
  });

  it('returns the principal for a known bearer token', async () => {
    const auth = container.get<IAuthService>(TYPES.AuthService);
    await expect(auth.authenticate('Bearer demo-user-token')).resolves.toEqual({
      subject: 'user-1',
      roles: ['user'],
    });
  });

  it('resolves admin roles for the admin token', async () => {
    const auth = container.get<IAuthService>(TYPES.AuthService);
    const principal = await auth.authenticate('Bearer demo-admin-token');
    expect(principal.roles).toContain('admin');
  });

  it('rejects a missing header', async () => {
    const auth = container.get<IAuthService>(TYPES.AuthService);
    await expect(auth.authenticate(null)).rejects.toThrow(UnauthorizedError);
    expect(logger.error).toHaveBeenCalled();
  });

  it('rejects a malformed header (not Bearer)', async () => {
    const auth = container.get<IAuthService>(TYPES.AuthService);
    await expect(auth.authenticate('Basic dXNlcg==')).rejects.toThrow(UnauthorizedError);
  });

  it('rejects an unknown token', async () => {
    const auth = container.get<IAuthService>(TYPES.AuthService);
    await expect(auth.authenticate('Bearer nope')).rejects.toThrow('unknown token');
  });
});
