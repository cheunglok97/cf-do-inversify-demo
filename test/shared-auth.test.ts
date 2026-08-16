import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { Container } from 'inversify';
import { TYPES } from '../src/types';
import { UserDO } from '../src/user-do';
import { OrderDO } from '../src/order-do';
import { createOrderContainer, createUserContainer } from '../src/container';
import { StaticTokenAuthService, type IAuthService } from '../src/services/auth.service';
import { UnauthorizedError } from '../src/errors';
import type { Env } from '../src/env';
import type { IUserService } from '../src/services/user.service';
import type { IOrderService } from '../src/services/order.service';

/**
 * Proof of the Case 2 showcase: AuthService is ONE shared binding. Substitute
 * it once and both UserDO and OrderDO see the same mock — no per-DO wiring.
 */

const fakeState = { storage: {} } as unknown as DurableObjectState;
const fakeEnv = {} as Env;

describe('shared AuthService binding', () => {
  it('both production composition roots resolve the same auth implementation', () => {
    const userAuth = createUserContainer(fakeState.storage).get<IAuthService>(TYPES.AuthService);
    const orderAuth = createOrderContainer(fakeState.storage).get<IAuthService>(TYPES.AuthService);
    expect(userAuth).toBeInstanceOf(StaticTokenAuthService);
    expect(orderAuth).toBeInstanceOf(StaticTokenAuthService);
  });

  it('substituting the binding once makes BOTH DOs see the mock', async () => {
    // One container, one mock bound to TYPES.AuthService — shared by both DOs.
    const sharedAuth: IAuthService = {
      authenticate: vi.fn(async () => {
        throw new UnauthorizedError('denied by shared mock');
      }),
    };
    const container = new Container();
    container.bind<IAuthService>(TYPES.AuthService).toConstantValue(sharedAuth);
    container
      .bind<IUserService>(TYPES.UserService)
      .toConstantValue({ getProfile: vi.fn(), createProfile: vi.fn(), updateProfile: vi.fn() });
    container
      .bind<IOrderService>(TYPES.OrderService)
      .toConstantValue({ createOrder: vi.fn(), listOrders: vi.fn(), getOrder: vi.fn() });

    const userDO = new UserDO(fakeState, fakeEnv, () => container);
    const orderDO = new OrderDO(fakeState, fakeEnv, () => container);

    const userRes = await userDO.fetch(new Request('https://do.local/users/u1'));
    const orderRes = await orderDO.fetch(new Request('https://do.local/orders'));

    expect(userRes.status).toBe(401);
    expect(orderRes.status).toBe(401);
    expect(sharedAuth.authenticate).toHaveBeenCalledTimes(2);
  });
});
