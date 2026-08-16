/**
 * Domain errors thrown by services and mapped to HTTP status codes by the DO
 * handlers. Keeping them here (not in any service) lets every DO share one
 * error-mapping table without importing unrelated service modules.
 */

/** Authentication failed: missing, malformed, or unknown credentials → 401. */
export class UnauthorizedError extends Error {
  constructor(message = 'unauthorized') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

/** Requested entity does not exist → 404. */
export class NotFoundError extends Error {
  constructor(message = 'not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}
