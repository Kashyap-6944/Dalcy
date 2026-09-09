import { randomUUID } from 'node:crypto';
import { userRepository } from './user.repository';
import { hashPassword, verifyPassword } from './password';
import { sessionService } from './session.service';
import type { UserRecord } from './user.types';

export const GENERIC_AUTH_ERROR = 'Invalid email or password.';

export class AuthValidationError extends Error {
  readonly statusCode = 400;
  readonly code = 'INVALID_AUTH_INPUT';
  readonly details: string[];

  constructor(details: string[]) {
    super(details[0] ?? 'Invalid input.');
    this.name = 'AuthValidationError';
    this.details = details;
  }
}

export class AuthConflictError extends Error {
  readonly statusCode = 409;
  readonly code = 'EMAIL_TAKEN';

  constructor() {
    super('An account with this email already exists.');
    this.name = 'AuthConflictError';
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function publicUser(user: UserRecord): {
  id: string;
  email: string;
  name: string;
  role: UserRecord['role'];
  status: UserRecord['status'];
  createdAt: string;
} {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
  };
}

export async function signup(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: UserRecord; token: string }> {
  const name = normalizeName(input.name);
  const email = normalizeEmail(input.email);
  const password = input.password ?? '';
  const details = validateSignup(name, email, password);

  if (details.length > 0) {
    throw new AuthValidationError(details);
  }

  const existing = await userRepository.getByEmail(email);
  if (existing) {
    throw new AuthConflictError();
  }

  const user = await userRepository.createWithPassword({
    id: randomUUID(),
    email,
    name,
    passwordHash: await hashPassword(password),
  });
  const token = await sessionService.create(user.id);
  return { user, token };
}

export async function login(input: {
  email: string;
  password: string;
}): Promise<{ user: UserRecord; token: string } | null> {
  const email = normalizeEmail(input.email);
  const password = input.password ?? '';

  if (!email || !password) {
    return null;
  }

  const storedHash = await userRepository.getPasswordHashByEmail(email);
  if (!storedHash) {
    await hashPassword(password);
    return null;
  }

  const matches = await verifyPassword(password, storedHash);
  if (!matches) {
    return null;
  }

  const user = await userRepository.getByEmail(email);
  if (!user || user.status !== 'active') {
    return null;
  }

  const token = await sessionService.create(user.id);
  return { user, token };
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function validateSignup(name: string, email: string, password: string): string[] {
  const details: string[] = [];

  if (name.length < 2 || name.length > 80) {
    details.push('Name must be between 2 and 80 characters.');
  }

  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    details.push('Enter a valid email address.');
  }

  if (password.length < 8) {
    details.push('Password must be at least 8 characters.');
  }

  if (password.length > 200) {
    details.push('Password is too long.');
  }

  return details;
}
