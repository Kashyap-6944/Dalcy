/**
 * Unit checks for the user-facing deployment failure model.
 */
import assert from "node:assert/strict";
import { classifyDeploymentFailure } from "../backend/src/deployments/failure-model.ts";

const health = classifyDeploymentFailure({
  failedStage: "container-run",
  error: "Health check failed: no healthy HTTP response from http://app:3000 within 30s",
});
assert.equal(health.code, "HEALTH_CHECK_ERROR");
assert.equal(health.title, "Your application could not start successfully.");
assert.match(health.explanation, /health check/i);
assert.match(health.hint, /PORT/);

const build = classifyDeploymentFailure({
  failedStage: "docker-build",
  error: "Docker build failed with exit code 1.",
});
assert.equal(build.code, "IMAGE_BUILD_ERROR");
assert.equal(build.stage, "Building application");

const timeout = classifyDeploymentFailure({
  failedStage: "docker-build",
  error: "Build exceeded the maximum duration of 600 seconds.",
});
assert.equal(timeout.code, "IMAGE_BUILD_ERROR");
assert.match(timeout.hint, /PUBLY_BUILD_TIMEOUT_SECONDS/);

const unsupported = classifyDeploymentFailure({
  failedStage: "runtime-plan",
  error: "Publy couldn't determine how to run this project.",
});
assert.equal(unsupported.code, "FRAMEWORK_NOT_SUPPORTED");

const quota = classifyDeploymentFailure({
  code: "PROJECT_LIMIT_EXCEEDED",
  error: "Project limit reached.",
});
assert.equal(quota.code, "QUOTA_ERROR");

const secrets = classifyDeploymentFailure({
  error: "SESSION_SECRET=super-secret-value DATABASE_URL=postgresql://u:p@h/db",
});
assert.equal(secrets.code, "INTERNAL_ERROR");
assert.equal(secrets.explanation.includes("super-secret-value"), false);

console.log("failure-model: 6 checks passed");
