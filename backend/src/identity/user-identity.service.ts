/**
 * Identity helpers that remain after the seeded-user provider was removed.
 * AUTH_SEED_DEV_USER=1 may still insert the historical local user row so
 * old fixture projects keep an owner. It never logs anyone in.
 */
import { userRepository } from './user.repository';
import {
  LOCAL_DEV_USER_EMAIL,
  LOCAL_DEV_USER_ID,
  LOCAL_DEV_USER_NAME,
  type UserRecord,
} from './user.types';

export async function seedDevelopmentUser(): Promise<UserRecord> {
  const now = new Date().toISOString();
  return userRepository.upsert({
    id: LOCAL_DEV_USER_ID,
    email: LOCAL_DEV_USER_EMAIL,
    name: LOCAL_DEV_USER_NAME,
    role: 'USER',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  });
}
