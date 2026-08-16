import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Container } from 'inversify';
import { TYPES } from '../src/types';
import { UserService, type IUserService } from '../src/services/user.service';
import { NotFoundError } from '../src/errors';
import type { IStorageService } from '../src/services/storage.service';
import type { ILogger } from '../src/services/logger.service';

function createMockStorage(): IStorageService & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: vi.fn(async (key: string) => data.get(key)) as IStorageService['get'],
    put: vi.fn(async (key: string, value: unknown) => {
      data.set(key, value);
    }),
    delete: vi.fn(async (key: string) => data.delete(key)),
  };
}

describe('UserService (mocked dependencies via container)', () => {
  let container: Container;
  let storage: ReturnType<typeof createMockStorage>;
  let logger: ILogger;

  beforeEach(() => {
    storage = createMockStorage();
    logger = { info: vi.fn(), error: vi.fn() };
    container = new Container();
    container.bind<IStorageService>(TYPES.StorageService).toConstantValue(storage);
    container.bind<ILogger>(TYPES.Logger).toConstantValue(logger);
    container.bind<IUserService>(TYPES.UserService).to(UserService);
  });

  it('creates a profile and persists it through the injected storage', async () => {
    const service = container.get<IUserService>(TYPES.UserService);
    const profile = await service.createProfile('Ada', 'ada@example.com');
    expect(profile).toMatchObject({ name: 'Ada', email: 'ada@example.com' });
    expect(storage.data.get(`user:${profile.id}`)).toEqual(profile);
    expect(logger.info).toHaveBeenCalledWith('user created', { id: profile.id });
  });

  it('rejects invalid create input without persisting', async () => {
    const service = container.get<IUserService>(TYPES.UserService);
    await expect(service.createProfile('', 'a@b.c')).rejects.toThrow(RangeError);
    await expect(service.createProfile('Ada', 'not-an-email')).rejects.toThrow(RangeError);
    expect(storage.put).not.toHaveBeenCalled();
  });

  it('gets an existing profile', async () => {
    storage.data.set('user:u1', { id: 'u1', name: 'Ada', email: 'ada@example.com' });
    const service = container.get<IUserService>(TYPES.UserService);
    await expect(service.getProfile('u1')).resolves.toMatchObject({ name: 'Ada' });
  });

  it('throws NotFoundError for a missing profile', async () => {
    const service = container.get<IUserService>(TYPES.UserService);
    await expect(service.getProfile('ghost')).rejects.toThrow(NotFoundError);
  });

  it('updates only the patched fields', async () => {
    storage.data.set('user:u1', { id: 'u1', name: 'Ada', email: 'ada@example.com' });
    const service = container.get<IUserService>(TYPES.UserService);
    const updated = await service.updateProfile('u1', { name: 'Ada Lovelace' });
    expect(updated).toEqual({ id: 'u1', name: 'Ada Lovelace', email: 'ada@example.com' });
    expect(storage.data.get('user:u1')).toEqual(updated);
  });

  it('rejects an invalid patch', async () => {
    storage.data.set('user:u1', { id: 'u1', name: 'Ada', email: 'ada@example.com' });
    const service = container.get<IUserService>(TYPES.UserService);
    await expect(service.updateProfile('u1', { email: 'bad' })).rejects.toThrow(RangeError);
    expect(storage.put).not.toHaveBeenCalled();
  });
});
