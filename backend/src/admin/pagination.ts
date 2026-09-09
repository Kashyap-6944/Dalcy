import type { PaginationMeta } from './admin.types';

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

export function parsePage(value: unknown, fallback = 1): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return parsed;
}

export function parsePageSize(
  value: unknown,
  fallback = DEFAULT_PAGE_SIZE,
): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.min(MAX_PAGE_SIZE, parsed);
}

export function parseSearch(value: unknown): string | undefined {
  const text = String(value ?? '').trim();
  if (!text) {
    return undefined;
  }
  return text.slice(0, 200);
}

export function ilikeContains(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

export function paginationMeta(
  page: number,
  pageSize: number,
  total: number,
): PaginationMeta {
  return {
    page,
    pageSize,
    total,
    totalPages: pageSize > 0 ? Math.ceil(total / pageSize) : 0,
  };
}
