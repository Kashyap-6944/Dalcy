"use client";

import { useCallback, useState } from "react";
import { AnimatePresence } from "framer-motion";
import Link from "next/link";
import { UploadStep } from "@/components/publish/UploadStep";
import { AnalysisStep } from "@/components/publish/AnalysisStep";
import { PublishingStep } from "@/components/publish/PublishingStep";
import { SuccessStep } from "@/components/publish/SuccessStep";

type Stage = "upload" | "analysis" | "publishing" | "success";

export default function PublishPage() {
  const [stage, setStage] = useState<Stage>("upload");
  const [folderName, setFolderName] = useState("");

  const onSelect = useCallback((name: string) => {
    setFolderName(name);
    setStage("analysis");
    // Fire-and-forget simulated API call
    fetch("http://localhost:4000/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folderName: name }),
    }).catch(() => {
      /* Demo works without backend */
    });
  }, []);

  const onAnalysisComplete = useCallback(() => {
    setStage("publishing");
    fetch("http://localhost:4000/api/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folderName }),
    }).catch(() => {});
  }, [folderName]);

  const onPublishComplete = useCallback(() => {
    setStage("success");
  }, []);

  const onReset = useCallback(() => {
    setFolderName("");
    setStage("upload");
  }, []);

  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-glow" />
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-60" />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#5b8def] to-[#3d6fd4]">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M3 7h8M7 3l4 4-4 4"
                stroke="white"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-zinc-100">
            Publy
          </span>
        </Link>

        {stage !== "upload" && stage !== "success" && (
          <div className="flex items-center gap-2 text-xs text-zinc-500">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                stage === "analysis" ? "bg-[#5b8def]" : "bg-[#3dd68c]"
              }`}
            />
            {stage === "analysis" ? "Analyzing" : "Publishing"}
          </div>
        )}
      </header>

      <main className="relative z-10 flex min-h-[calc(100vh-88px)] items-center justify-center px-6 pb-16">
        <AnimatePresence mode="wait">
          {stage === "upload" && (
            <UploadStep key="upload" onSelect={onSelect} />
          )}
          {stage === "analysis" && (
            <AnalysisStep
              key="analysis"
              folderName={folderName}
              onComplete={onAnalysisComplete}
            />
          )}
          {stage === "publishing" && (
            <PublishingStep key="publishing" onComplete={onPublishComplete} />
          )}
          {stage === "success" && (
            <SuccessStep key="success" onReset={onReset} />
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
