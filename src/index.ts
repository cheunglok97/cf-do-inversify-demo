import 'reflect-metadata';
import { CounterDO } from './counter-do';
import { UserDO } from './user-do';
import { OrderDO } from './order-do';
import type { Env } from './env';

export { CounterDO, UserDO, OrderDO };
export type { Env };

/**
 * Worker entry point. Routes by path prefix to the owning Durable Object
 * class, each pinned to a single named instance. A real app would derive the
 * DO id from the request (user id, room name, ...); one instance per class
 * keeps the demo focused.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    const namespace = pathname.startsWith('/users')
      ? env.USER_DO
      : pathname.startsWith('/orders')
        ? env.ORDER_DO
        : env.COUNTER_DO;

    const stub = namespace.get(namespace.idFromName('global'));
    return stub.fetch(request);
  },
};
