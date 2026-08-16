import 'reflect-metadata';
import { CounterDO, type Env } from './counter-do';

export { CounterDO };

/**
 * Worker entry point. Routes every request to a single named Durable Object
 * instance ("global"). A real app would derive the DO id from the request
 * (user id, room name, ...); one instance keeps the demo focused.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const id = env.COUNTER_DO.idFromName('global');
    const stub = env.COUNTER_DO.get(id);
    return stub.fetch(request);
  },
};
