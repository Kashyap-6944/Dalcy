/**
 * Request-scoped current user.
 *
 * Authentication middleware binds the session user into AsyncLocalStorage.
 * Controllers and services read it here — they never accept a user ID from
 * the client. There is no process-global seeded identity.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { UserRecord } from './user.types';

export class UnauthenticatedError extends Error {
  readonly statusCode = 401;
  readonly code = 'UNAUTHENTICATED';

  constructor(message = 'Authentication required') {
    super(message);
    this.name = 'UnauthenticatedError';
  }
}

const storage = new AsyncLocalStorage<UserRecord>();

export class CurrentUserContext {
  run<T>(user: UserRecord, fn: () => T): T {
    return storage.run(user, fn);
  }

  tryGetCurrentUser(): UserRecord | undefined {
    return storage.getStore();
  }

  getCurrentUser(): UserRecord {
    const user = storage.getStore();
    if (!user) {
      throw new UnauthenticatedError();
    }
    return user;
  }
}

export const currentUserContext = new CurrentUserContext();
