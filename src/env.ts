/** Worker bindings shared by the entry point and all Durable Object classes. */
export interface Env {
  COUNTER_DO: DurableObjectNamespace;
  USER_DO: DurableObjectNamespace;
  ORDER_DO: DurableObjectNamespace;
}
