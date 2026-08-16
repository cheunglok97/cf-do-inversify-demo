import { inject, injectable } from 'inversify';
import { TYPES } from '../types';
import { NotFoundError } from '../errors';
import type { IStorageService } from './storage.service';
import type { ILogger } from './logger.service';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
}

export interface UserProfilePatch {
  name?: string;
  email?: string;
}

/**
 * User domain logic. Persists through the injectable storage interface only —
 * same rule as CounterService: no platform APIs, no HTTP concerns.
 */
export interface IUserService {
  getProfile(id: string): Promise<UserProfile>;
  createProfile(name: string, email: string): Promise<UserProfile>;
  updateProfile(id: string, patch: UserProfilePatch): Promise<UserProfile>;
}

const userKey = (id: string) => `user:${id}`;

@injectable()
export class UserService implements IUserService {
  constructor(
    @inject(TYPES.StorageService) private readonly storage: IStorageService,
    @inject(TYPES.Logger) private readonly logger: ILogger,
  ) {}

  async getProfile(id: string): Promise<UserProfile> {
    const profile = await this.storage.get<UserProfile>(userKey(id));
    if (!profile) {
      throw new NotFoundError(`user ${id} not found`);
    }
    return profile;
  }

  async createProfile(name: string, email: string): Promise<UserProfile> {
    if (!name.trim()) {
      throw new RangeError('name must be non-empty');
    }
    if (!email.includes('@')) {
      throw new RangeError('email must contain @');
    }
    const profile: UserProfile = { id: crypto.randomUUID(), name, email };
    await this.storage.put(userKey(profile.id), profile);
    this.logger.info('user created', { id: profile.id });
    return profile;
  }

  async updateProfile(id: string, patch: UserProfilePatch): Promise<UserProfile> {
    const current = await this.getProfile(id);
    if (patch.name !== undefined && !patch.name.trim()) {
      throw new RangeError('name must be non-empty');
    }
    if (patch.email !== undefined && !patch.email.includes('@')) {
      throw new RangeError('email must contain @');
    }
    const updated: UserProfile = { ...current, ...patch };
    await this.storage.put(userKey(id), updated);
    this.logger.info('user updated', { id });
    return updated;
  }
}
