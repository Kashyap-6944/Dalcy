/**
 * Initial beta plan catalog.
 *
 * Enforcement never reads these constants at request time — it reads the
 * `plans` table. Bootstrap upserts this catalog so limits stay configurable
 * in one place instead of being scattered through controllers.
 */
export const DEFAULT_PLAN_KEY = 'FREE';

export type PlanCatalogEntry = {
  id: string;
  key: string;
  displayName: string;
  maxProjects: number;
  maxTotalStorageBytes: number;
  maxUploadBytes: number;
};

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

export const PLAN_CATALOG: readonly PlanCatalogEntry[] = [
  {
    id: 'free',
    key: 'FREE',
    displayName: 'Free',
    maxProjects: 3,
    maxTotalStorageBytes: 100 * MIB,
    maxUploadBytes: 25 * MIB,
  },
  {
    id: 'basic',
    key: 'BASIC',
    displayName: 'Basic',
    maxProjects: 10,
    maxTotalStorageBytes: 1 * GIB,
    maxUploadBytes: 100 * MIB,
  },
  {
    id: 'premium',
    key: 'PREMIUM',
    displayName: 'Premium',
    maxProjects: 50,
    maxTotalStorageBytes: 10 * GIB,
    maxUploadBytes: 250 * MIB,
  },
];

export function catalogEntryByKey(key: string): PlanCatalogEntry | undefined {
  return PLAN_CATALOG.find((plan) => plan.key === key);
}
