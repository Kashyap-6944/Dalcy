/**
 * Normalized deployment failures for users, CLI, and admin views.
 *
 * Technical Docker/engine strings stay in logs. This layer is the only
 * user-facing explanation of why a publish did not go live.
 */
export const FAILURE_CODES = [
  'UPLOAD_ERROR',
  'EXTRACTION_ERROR',
  'PROJECT_ANALYSIS_ERROR',
  'FRAMEWORK_NOT_SUPPORTED',
  'DEPENDENCY_INSTALL_ERROR',
  'BUILD_ERROR',
  'IMAGE_BUILD_ERROR',
  'CONTAINER_START_ERROR',
  'HEALTH_CHECK_ERROR',
  'RUNTIME_ERROR',
  'QUOTA_ERROR',
  'INTERNAL_ERROR',
] as const;

export type FailureCode = (typeof FAILURE_CODES)[number];

export type PublicDeploymentFailure = {
  code: FailureCode;
  stage: string;
  title: string;
  explanation: string;
  hint: string;
};

export type ClassifyFailureInput = {
  failedStage?: string | null;
  error?: string | null;
  code?: string | null;
};

const QUOTA_CODES = new Set([
  'PROJECT_LIMIT_EXCEEDED',
  'STORAGE_LIMIT_EXCEEDED',
  'UPLOAD_SIZE_LIMIT_EXCEEDED',
]);

export function classifyDeploymentFailure(
  input: ClassifyFailureInput,
): PublicDeploymentFailure {
  const error = stripSecrets((input.error ?? '').trim());
  const lower = error.toLowerCase();
  const failedStage = (input.failedStage ?? '').trim().toLowerCase();
  const code = (input.code ?? '').trim().toUpperCase();

  if (QUOTA_CODES.has(code) || lower.includes('plan limit')) {
    return failure(
      'QUOTA_ERROR',
      'Plan limits',
      'This publish exceeds your current plan.',
      error ||
        'Your current plan does not have enough project or storage capacity for this upload.',
      'Open Plans to request a higher limit, or delete an unused project and try again.',
    );
  }

  if (
    failedStage === 'analyze' ||
    lower.includes('could not analyze') ||
    lower.includes('failed to analyze')
  ) {
    return failure(
      'PROJECT_ANALYSIS_ERROR',
      'Project analysis',
      'Publy could not understand this project.',
      'Publy read your ZIP but could not determine how the application is structured.',
      'Make sure the ZIP contains your project files at the root (package.json, requirements.txt, or similar), then upload again.',
    );
  }

  if (
    failedStage === 'runtime-plan' ||
    lower.includes("couldn't determine how to run") ||
    lower.includes('could not determine how to run') ||
    lower.includes('unsupported')
  ) {
    return failure(
      'FRAMEWORK_NOT_SUPPORTED',
      'Runtime planning',
      'Publy does not know how to run this project yet.',
      error ||
        'Publy could not map this project to a supported runtime.',
      'Zip a Node, Python, or static web project that Publy can detect, or include a startable package.json / requirements.txt at the project root.',
    );
  }

  if (
    lower.includes('npm err') ||
    lower.includes('pnpm') && lower.includes('not found') ||
    lower.includes('yarn') && lower.includes('not found') ||
    lower.includes('pip install') ||
    lower.includes('failed to install')
  ) {
    return failure(
      'DEPENDENCY_INSTALL_ERROR',
      'Installing dependencies',
      'Your application dependencies could not be installed.',
      'Publy reached the install step, but the package manager reported an error.',
      'Check that lockfiles and dependency names are valid, then publish again. Details are in the build logs.',
    );
  }

  if (
    lower.includes('build exceeded the maximum duration') ||
    lower.includes('build timeout')
  ) {
    return failure(
      'IMAGE_BUILD_ERROR',
      'Building application',
      'The build took too long and was stopped.',
      error ||
        'Publy stopped the build after it exceeded the configured time limit.',
      'Simplify the build, drop unused dependencies, or ask an operator to raise PUBLY_BUILD_TIMEOUT_SECONDS.',
    );
  }

  if (
    failedStage === 'docker-build' ||
    lower.includes('docker build failed') ||
    lower.includes('image id')
  ) {
    return failure(
      'IMAGE_BUILD_ERROR',
      'Building application',
      'Publy could not build your application.',
      'The project was analyzed, but the application image did not build successfully.',
      'Check the build logs for compiler or Dockerfile errors, fix the project, and publish again.',
    );
  }

  if (
    lower.includes('health check failed') ||
    lower.includes('no healthy http response')
  ) {
    return failure(
      'HEALTH_CHECK_ERROR',
      'Checking health',
      'Your application could not start successfully.',
      'Publy built your application, but it did not respond to the HTTP health check in time.',
      'Check the start command and ensure the app listens on 0.0.0.0 and the port Publy provides (PORT).',
    );
  }

  if (
    failedStage === 'container-run' ||
    lower.includes('docker run failed') ||
    lower.includes('container exited') ||
    lower.includes('did not reach running state')
  ) {
    return failure(
      'CONTAINER_START_ERROR',
      'Starting application',
      'Your application container did not stay running.',
      'Publy built an image but the process exited or failed to start.',
      'Check the start command, required environment variables, and the build logs, then publish again.',
    );
  }

  if (failedStage === 'dockerfile') {
    return failure(
      'BUILD_ERROR',
      'Preparing runtime',
      'Publy could not prepare a runtime for this project.',
      error || 'Dockerfile generation failed.',
      'Retry the publish. If it fails again, the project layout may be unsupported.',
    );
  }

  if (
    lower.includes('extract') ||
    lower.includes('invalid zip') ||
    lower.includes('end of central directory')
  ) {
    return failure(
      'EXTRACTION_ERROR',
      'Unpacking project',
      'Publy could not unpack this ZIP.',
      'The file was received but could not be extracted as a project archive.',
      'Re-zip the project folder (not a single inner folder of junk files) and upload again.',
    );
  }

  if (failedStage === 'lookup' && lower.includes('not found')) {
    return failure(
      'UPLOAD_ERROR',
      'Upload',
      'This publish session is no longer available.',
      'Publy no longer has the uploaded files for this deployment.',
      'Upload the ZIP again to start a new publish.',
    );
  }

  if (
    lower.includes('docker') &&
    (lower.includes('daemon') ||
      lower.includes('pipe/docker') ||
      lower.includes('docker.sock') ||
      lower.includes('cannot connect'))
  ) {
    return failure(
      'RUNTIME_ERROR',
      'Runtime',
      'Publy could not reach the build runtime.',
      'The host Docker engine is not reachable from Publy.',
      'This is an operator issue. Retry in a few minutes, or contact the person running Publy.',
    );
  }

  if (failedStage === 'lookup') {
    return failure(
      'INTERNAL_ERROR',
      'Publish',
      'Publy could not start this deployment.',
      error || 'The deployment id was missing or invalid.',
      'Upload the project again.',
    );
  }

  return failure(
    'INTERNAL_ERROR',
    failedStage ? humanStage(failedStage) : 'Publish',
    'Something went wrong while publishing your application.',
    error
      ? clip(error, 220)
      : 'Publy hit an unexpected error before the app could go live.',
    'Retry the publish. If it keeps failing, open the build logs and share them with the Publy operator.',
  );
}

export function formatFailureForCli(failure: PublicDeploymentFailure): string {
  return [failure.explanation, '', failure.hint].join('\n');
}

function failure(
  code: FailureCode,
  stage: string,
  title: string,
  explanation: string,
  hint: string,
): PublicDeploymentFailure {
  return { code, stage, title, explanation, hint };
}

function humanStage(failedStage: string): string {
  switch (failedStage) {
    case 'analyze':
      return 'Project analysis';
    case 'runtime-plan':
      return 'Runtime planning';
    case 'dockerfile':
      return 'Preparing runtime';
    case 'docker-build':
      return 'Building application';
    case 'container-run':
      return 'Starting application';
    default:
      return 'Publish';
  }
}

function clip(value: string, max: number): string {
  const cleaned = stripSecrets(value).replace(/^ERROR:\s*/i, "").trim();
  if (cleaned.length <= max) {
    return cleaned;
  }
  return `${cleaned.slice(0, max - 1)}…`;
}

function stripSecrets(value: string): string {
  return value
    .replace(/postgresql:\/\/[^@\s/]+@/gi, "postgresql://***@")
    .replace(
      /\b(SESSION_SECRET|DATABASE_URL|PASSWORD|SECRET|TOKEN|API_KEY)\s*[=:]\s*\S+/gi,
      "$1=***",
    );
}
