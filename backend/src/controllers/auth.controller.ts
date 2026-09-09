import type { Request, Response } from 'express';
import {
  AuthConflictError,
  AuthValidationError,
  GENERIC_AUTH_ERROR,
  login,
  publicUser,
  signup,
} from '../identity/auth.service';
import { currentUserContext } from '../identity/current-user.context';
import { sessionService } from '../identity/session.service';

export async function signupUser(req: Request, res: Response): Promise<void> {
  try {
    const body = asObject(req.body);
    const result = await signup({
      name: stringField(body, 'name'),
      email: stringField(body, 'email'),
      password: stringField(body, 'password'),
    });
    sessionService.setCookie(res, result.token);
    res.status(201).json({
      success: true,
      user: publicUser(result.user),
      token: result.token,
    });
  } catch (error) {
    writeAuthError(res, error);
  }
}

export async function loginUser(req: Request, res: Response): Promise<void> {
  try {
    const body = asObject(req.body);
    const result = await login({
      email: stringField(body, 'email'),
      password: stringField(body, 'password'),
    });

    if (!result) {
      res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        error: GENERIC_AUTH_ERROR,
      });
      return;
    }

    sessionService.setCookie(res, result.token);
    res.status(200).json({
      success: true,
      user: publicUser(result.user),
      token: result.token,
    });
  } catch (error) {
    writeAuthError(res, error);
  }
}

export async function logoutUser(req: Request, res: Response): Promise<void> {
  await sessionService.revoke(sessionService.readToken(req));
  sessionService.clearCookie(res);
  res.status(200).json({
    success: true,
  });
}

export function getCurrentAuthenticatedUser(
  _req: Request,
  res: Response,
): void {
  const user = currentUserContext.getCurrentUser();
  res.status(200).json({
    success: true,
    user: publicUser(user),
  });
}

function asObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {};
  }
  return body as Record<string, unknown>;
}

function stringField(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === 'string' ? value : '';
}

function writeAuthError(res: Response, error: unknown): void {
  if (error instanceof AuthValidationError) {
    res.status(error.statusCode).json({
      success: false,
      code: error.code,
      error: error.message,
      details: error.details,
    });
    return;
  }

  if (error instanceof AuthConflictError) {
    res.status(error.statusCode).json({
      success: false,
      code: error.code,
      error: error.message,
    });
    return;
  }

  res.status(500).json({
    success: false,
    error: 'Authentication request failed.',
  });
}
