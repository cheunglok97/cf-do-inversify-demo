import type { Container } from 'inversify';
import { createUserContainer } from './container';
import { TYPES } from './types';
import { NotFoundError, UnauthorizedError } from './errors';
import type { IAuthService } from './services/auth.service';
import type { IUserService, UserProfilePatch } from './services/user.service';
import type { Env } from './env';

/**
 * User Durable Object. Same THIN-handler discipline as CounterDO:
 * authenticate → parse → delegate to the service → serialize. Auth runs
 * before any domain call, so a rejected token never touches UserService.
 */
export class UserDO {
  private readonly container: Container;

  constructor(
    state: DurableObjectState,
    _env: Env,
    containerFactory: (storage: DurableObjectStorage) => Container = createUserContainer,
  ) {
    this.container = containerFactory(state.storage);
  }

  async fetch(request: Request): Promise<Response> {
    const auth = this.container.get<IAuthService>(TYPES.AuthService);
    const users = this.container.get<IUserService>(TYPES.UserService);
    const url = new URL(request.url);

    try {
      await auth.authenticate(request.headers.get('authorization'));

      const idMatch = url.pathname.match(/^\/users\/([^/]+)$/);
      if (request.method === 'GET' && idMatch?.[1]) {
        return json(await users.getProfile(idMatch[1]));
      }
      if (request.method === 'POST' && url.pathname === '/users') {
        const body = (await request.json()) as { name?: string; email?: string };
        return json(await users.createProfile(body.name ?? '', body.email ?? ''), 201);
      }
      if (request.method === 'PUT' && idMatch?.[1]) {
        const patch = (await request.json()) as UserProfilePatch;
        return json(await users.updateProfile(idMatch[1], patch));
      }
      return json({ error: 'not found' }, 404);
    } catch (err) {
      return mapError(err);
    }
  }
}

function mapError(err: unknown): Response {
  if (err instanceof UnauthorizedError) {
    return json({ error: err.message }, 401);
  }
  if (err instanceof NotFoundError) {
    return json({ error: err.message }, 404);
  }
  if (err instanceof RangeError) {
    return json({ error: err.message }, 400);
  }
  throw err;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
