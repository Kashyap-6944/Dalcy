/**
 * Shared spinner utilities.
 *
 * Keeps terminal progress behavior consistent across publish and restart.
 */
import ora, { type Ora } from 'ora';
import type { DeploymentStatus } from '../services/api.js';

const DEPLOYMENT_STAGES = [
  'Analyzing project',
  'Preparing runtime',
  'Building application',
  'Starting application',
] as const;

export function startSpinner(text: string): Ora {
  return ora(text).start();
}

export class DeploymentSpinner {
  private active: Ora | undefined;
  private activeStage = -1;

  /** Index of the stage currently spinning (-1 before the first stage). */
  get stageIndex(): number {
    return this.activeStage;
  }

  update(status: DeploymentStatus, extras?: { queued?: boolean }): void {
    if (extras?.queued) {
      if (this.activeStage < 2) {
        this.update('BUILDING');
      }
      this.setDetail('Waiting for available build capacity');
      return;
    }

    const target = statusToStage(status);
    if (target === null || target <= this.activeStage) {
      return;
    }

    while (this.activeStage < target) {
      if (this.active) {
        // Force the plain stage label so a streamed detail line isn't frozen
        // into the completed output.
        this.active.succeed(DEPLOYMENT_STAGES[this.activeStage]);
      }

      this.activeStage += 1;
      this.active = ora(DEPLOYMENT_STAGES[this.activeStage]).start();
    }
  }

  /** Shows live progress detail (e.g. docker build output) under the stage. */
  setDetail(detail: string): void {
    if (!this.active || this.activeStage < 0) {
      return;
    }

    const base = DEPLOYMENT_STAGES[this.activeStage];
    this.active.text = detail ? `${base} › ${detail}` : base;
  }

  succeed(): void {
    while (this.activeStage < DEPLOYMENT_STAGES.length - 1) {
      if (this.active) {
        this.active.succeed(DEPLOYMENT_STAGES[this.activeStage]);
      }

      this.activeStage += 1;
      this.active = ora(DEPLOYMENT_STAGES[this.activeStage]).start();
    }

    this.active?.succeed(DEPLOYMENT_STAGES[this.activeStage]);
    this.active = undefined;
  }

  fail(message: string): void {
    if (this.active) {
      this.active.fail(message);
      this.active = undefined;
      return;
    }

    ora(message).fail();
  }
}

function statusToStage(status: DeploymentStatus): number | null {
  switch (status) {
    case 'UPLOADED':
      return 0;
    case 'ANALYZED':
      return 1;
    case 'PLANNED':
    case 'BUILDING':
      return 2;
    case 'RUNNING':
      return 3;
    default:
      return null;
  }
}
