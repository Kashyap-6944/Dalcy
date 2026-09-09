"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { DeploymentFailure } from "@/components/magic-upload/DeploymentFailure";
import { MagicUploadShell } from "@/components/magic-upload/MagicUploadShell";
import { UploadDropzone } from "@/components/magic-upload/UploadDropzone";
import { WelcomeOnboarding } from "@/components/onboarding/WelcomeOnboarding";
import { PublishingExperience } from "@/components/publishing/PublishingExperience";
import { useMagicDeploy } from "@/hooks/useMagicDeploy";

/**
 * Magic Upload — authenticated publish flow.
 * ZIP drop → full-screen Publishing Experience → /deploy/[id] for live stages.
 */
export default function PublishPage() {
  return (
    <Suspense>
      <PublishPageInner />
    </Suspense>
  );
}

function PublishPageInner() {
  const searchParams = useSearchParams();
  const { phase, fileName, error, failure, publish, reset } = useMagicDeploy();
  const [showWelcome, setShowWelcome] = useState(
    searchParams?.get("welcome") === "1",
  );

  return (
    <AnimatePresence mode="wait">
      {phase === "idle" && showWelcome && (
        <motion.div
          key="welcome"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.35 }}
        >
          <MagicUploadShell>
            <WelcomeOnboarding onContinue={() => setShowWelcome(false)} />
          </MagicUploadShell>
        </motion.div>
      )}

      {phase === "idle" && !showWelcome && (
        <motion.div
          key="idle"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.35 }}
        >
          <MagicUploadShell>
            <UploadDropzone onFile={(file) => void publish(file)} />
          </MagicUploadShell>
        </motion.div>
      )}

      {(phase === "uploading" || phase === "deploying") && (
        <motion.div
          key="publishing"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, filter: "blur(4px)" }}
          transition={{ duration: 0.4 }}
        >
          <PublishingExperience
            fileName={fileName}
            phase={phase === "uploading" ? "uploading" : "deploying"}
          />
        </motion.div>
      )}

      {phase === "failed" && (
        <motion.div
          key="failed"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
        >
          <MagicUploadShell>
            <DeploymentFailure
              reason={error}
              failure={failure}
              onRetry={reset}
            />
          </MagicUploadShell>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
