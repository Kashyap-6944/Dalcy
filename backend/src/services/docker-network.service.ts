/**
 * Ensures the named Docker network for user application containers exists.
 *
 * PostgreSQL and other data services must not join this network.
 * Failure is non-fatal at boot so auth tests can run without Docker;
 * container run will fail later with a clear Docker error.
 */
import { env } from '../config/env';
import { dockerClient } from './docker-client.service';

export async function ensureRuntimeNetwork(): Promise<boolean> {
  const created = await dockerClient.ensureNetwork(env.runtimeNetwork);
  return created;
}
