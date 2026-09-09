import { query } from '../db/pool';
import { asUserRole, type UserRecord, type UserRole, type UserStatus } from './user.types';

type UserRow = {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  password_hash: string | null;
  created_at: Date;
  updated_at: Date;
};

export class UserRepository {
  async upsert(user: UserRecord, passwordHash: string | null = null): Promise<UserRecord> {
    const result = await query<UserRow>(
      `
      INSERT INTO users (id, email, name, role, status, password_hash, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (email) DO UPDATE SET
        name = EXCLUDED.name,
        role = EXCLUDED.role,
        status = EXCLUDED.status,
        updated_at = EXCLUDED.updated_at
      RETURNING id, email, name, role, status, password_hash, created_at, updated_at
      `,
      [
        user.id,
        user.email,
        user.name,
        user.role,
        user.status,
        passwordHash,
        user.createdAt,
        user.updatedAt,
      ],
    );

    return mapUser(result.rows[0]);
  }

  async createWithPassword(input: {
    id: string;
    email: string;
    name: string;
    passwordHash: string;
    role?: UserRole;
  }): Promise<UserRecord> {
    const now = new Date().toISOString();
    const result = await query<UserRow>(
      `
      INSERT INTO users (id, email, name, role, status, password_hash, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'active', $5, $6, $6)
      RETURNING id, email, name, role, status, password_hash, created_at, updated_at
      `,
      [
        input.id,
        input.email,
        input.name,
        input.role ?? 'USER',
        input.passwordHash,
        now,
      ],
    );
    return mapUser(result.rows[0]);
  }

  async getById(id: string): Promise<UserRecord | undefined> {
    const result = await query<UserRow>(
      `SELECT id, email, name, role, status, password_hash, created_at, updated_at
       FROM users WHERE id = $1`,
      [id],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : undefined;
  }

  async getByEmail(email: string): Promise<UserRecord | undefined> {
    const result = await query<UserRow>(
      `SELECT id, email, name, role, status, password_hash, created_at, updated_at
       FROM users WHERE email = $1`,
      [email],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : undefined;
  }

  async getPasswordHashByEmail(email: string): Promise<string | null | undefined> {
    const result = await query<{ password_hash: string | null }>(
      `SELECT password_hash FROM users WHERE email = $1`,
      [email],
    );
    if (!result.rows[0]) {
      return undefined;
    }
    return result.rows[0].password_hash;
  }

  async updateRole(userId: string, role: UserRole): Promise<UserRecord | undefined> {
    const result = await query<UserRow>(
      `
      UPDATE users
      SET role = $2, updated_at = now()
      WHERE id = $1
      RETURNING id, email, name, role, status, password_hash, created_at, updated_at
      `,
      [userId, role],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : undefined;
  }
}

export const userRepository = new UserRepository();

function mapUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: asUserRole(row.role),
    status: row.status as UserStatus,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
