import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Container } from 'inversify';
import { TYPES } from '../src/types';
import { UserDO } from '../src/user-do';
import { NotFoundError, UnauthorizedError } from '../src/errors';
import type { Env } from '../src/env';
import type { IAuthService, Principal } from '../src/services/auth.service';
import type { IUserService } from '../src/services/user.service';

const principal: Principal = { subject: 'user-1', roles: ['user'] };
const profile = { id: 'u1', name: 'Ada', email: 'ada@example.com' };

function createMockAuth(): IAuthService {
  return { authenticate: vi.fn(async () => principal) };
}

function createMockUserService(): IUserService {
  return {
    getProfile: vi.fn(async () => profile),
    createProfile: vi.fn(async (name: string, email: string) => ({ id: 'u2', name, email })),
    updateProfile: vi.fn(async (id: string, patch) => ({ ...profile, id, ...patch })),
  };
}

const fakeState = { storage: {} } as unknown as DurableObjectState;
const fakeEnv = {} as Env;

describe('UserDO handlers (auth + service mocked via container factory)', () => {
  let auth: IAuthService;
  let users: IUserService;
  let durableObject: UserDO;

  beforeEach(() => {
    auth = createMockAuth();
    users = createMockUserService();
    durableObject = new UserDO(fakeState, fakeEnv, () => {
      const container = new Container();
      container.bind<IAuthService>(TYPES.AuthService).toConstantValue(auth);
      container.bind<IUserService>(TYPES.UserService).toConstantValue(users);
      return container;
    });
  });

  it('GET /users/:id authenticates then delegates to getProfile', async () => {
    const res = await durableObject.fetch(
      new Request('https://do.local/users/u1', {
        headers: { authorization: 'Bearer demo-user-token' },
      }),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual(profile);
    expect(auth.authenticate).toHaveBeenCalledWith('Bearer demo-user-token');
    expect(users.getProfile).toHaveBeenCalledWith('u1');
  });

  it('POST /users creates a profile and returns 201', async () => {
    const res = await durableObject.fetch(
      new Request('https://do.local/users', {
        method: 'POST',
        body: JSON.stringify({ name: 'Grace', email: 'grace@example.com' }),
      }),
    );
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toMatchObject({ name: 'Grace' });
    expect(users.createProfile).toHaveBeenCalledWith('Grace', 'grace@example.com');
  });

  it('PUT /users/:id delegates the patch', async () => {
    const res = await durableObject.fetch(
      new Request('https://do.local/users/u1', {
        method: 'PUT',
        body: JSON.stringify({ name: 'Ada Lovelace' }),
      }),
    );
    expect(res.status).toBe(200);
    expect(users.updateProfile).toHaveBeenCalledWith('u1', { name: 'Ada Lovelace' });
  });

  it('returns 401 when auth rejects, WITHOUT touching the user service', async () => {
    vi.mocked(auth.authenticate).mockRejectedValueOnce(new UnauthorizedError('unknown token'));
    const res = await durableObject.fetch(new Request('https://do.local/users/u1'));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: 'unknown token' });
    expect(users.getProfile).not.toHaveBeenCalled();
    expect(users.createProfile).not.toHaveBeenCalled();
    expect(users.updateProfile).not.toHaveBeenCalled();
  });

  it('maps NotFoundError to 404 and RangeError to 400', async () => {
    vi.mocked(users.getProfile).mockRejectedValueOnce(new NotFoundError('user ghost not found'));
    const missing = await durableObject.fetch(new Request('https://do.local/users/ghost'));
    expect(missing.status).toBe(404);

    vi.mocked(users.createProfile).mockRejectedValueOnce(new RangeError('name must be non-empty'));
    const invalid = await durableObject.fetch(
      new Request('https://do.local/users', { method: 'POST', body: JSON.stringify({}) }),
    );
    expect(invalid.status).toBe(400);
  });

  it('returns 404 for unknown routes without touching the domain service', async () => {
    const res = await durableObject.fetch(new Request('https://do.local/nope'));
    expect(res.status).toBe(404);
    expect(users.getProfile).not.toHaveBeenCalled();
  });
});
