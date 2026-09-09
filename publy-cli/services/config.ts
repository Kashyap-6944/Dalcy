/**
 * CLI runtime configuration.
 *
 * PUBLY_API_URL may point at a local backend today or a versioned cloud API
 * later. Keep URL policy out of individual commands.
 */
export type CliConfig = {
  apiUrl: string;
  /** Origin for canonical /p/<slug> public URLs (Publy frontend edge). */
  publicAppBaseUrl: string;
  pollIntervalMs: number;
  pollTimeoutMs: number;
};

export function getConfig(): CliConfig {
  return {
    apiUrl: (process.env.PUBLY_API_URL ?? 'http://localhost:4000').replace(
      /\/+$/,
      '',
    ),
    publicAppBaseUrl: (
      process.env.PUBLY_PUBLIC_URL ??
      process.env.PUBLIC_APP_BASE_URL ??
      process.env.PUBLIC_SHARE_BASE_URL ??
      'http://localhost:3000'
    ).replace(/\/+$/, ''),
    pollIntervalMs: 2_000,
    pollTimeoutMs: 10 * 60 * 1_000,
  };
}

/** Canonical public URL through Publy — never a Docker host port. */
export function buildPublicAppUrl(shareSlug: string): string {
  return `${getConfig().publicAppBaseUrl}/p/${shareSlug}`;
}
