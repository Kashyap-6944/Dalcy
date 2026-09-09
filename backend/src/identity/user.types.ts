export type UserRole = 'USER' | 'ADMIN';
export type UserStatus = 'active';

export type UserRecord = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
};

export function isAdminRole(role: string | undefined): role is 'ADMIN' {
  return role === 'ADMIN';
}

export function asUserRole(role: string | undefined): UserRole {
  return role === 'ADMIN' ? 'ADMIN' : 'USER';
}

/**
 * Historical local-development identity. Kept only when AUTH_SEED_DEV_USER=1
 * so old fixture projects remain owned. Never used as an automatic session.
 */
export const LOCAL_DEV_USER_ID = '00000000-0000-4000-8000-000000000001';
export const LOCAL_DEV_USER_EMAIL = 'publy-local-user@localhost';
export const LOCAL_DEV_USER_NAME = 'publy-local-user';
