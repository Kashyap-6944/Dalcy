/**
 * Terminal output helpers.
 *
 * Commands provide data; this module owns consistent colors, detail layouts,
 * table rendering, framework labels, and duration formatting.
 */
import chalk from 'chalk';

export function printSuccess(message: string): void {
  console.log(chalk.green(`✓ ${message}`));
}

export function printError(message: string): void {
  console.error(chalk.red(`✗ ${message}`));
}

export function printDetails(
  rows: Array<[label: string, value: string | number | null]>,
): void {
  console.log();
  for (const [label, value] of rows) {
    console.log(chalk.dim(label));
    console.log(chalk.bold(value ?? '—'));
    console.log();
  }
}

export function printTable(headers: string[], rows: string[][]): void {
  const widths = headers.map((header, index) =>
    Math.max(
      header.length,
      ...rows.map((row) => (row[index] ?? '').length),
    ),
  );
  const formatRow = (row: string[]) =>
    row
      .map((cell, index) => cell.padEnd(widths[index]))
      .join('  ')
      .trimEnd();

  console.log(chalk.bold(formatRow(headers)));
  console.log(chalk.dim(widths.map((width) => '─'.repeat(width)).join('  ')));

  for (const row of rows) {
    console.log(formatRow(row));
  }
}

export function formatFramework(framework: string | null): string {
  switch (framework) {
    case 'nextjs':
      return 'Next.js';
    case 'react-vite':
      return 'React (Vite)';
    case 'express-vite':
      return 'Express + Vite';
    case 'nestjs':
      return 'NestJS';
    case 'fastapi':
      return 'FastAPI';
    case 'fastify':
      return 'Fastify';
    case 'express':
      return 'Express';
    case 'flask':
      return 'Flask';
    default:
      return framework ?? 'Unknown';
  }
}

export function formatDuration(milliseconds: number): string {
  if (milliseconds < 1_000) {
    return `${milliseconds}ms`;
  }

  return `${Math.round(milliseconds / 1_000)}s`;
}

export function formatDate(value: string | null): string {
  if (!value) {
    return '—';
  }

  return new Date(value).toLocaleString();
}
