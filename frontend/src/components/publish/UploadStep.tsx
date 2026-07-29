"use client";

import { useCallback, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Check, FolderOpen, Upload } from "lucide-react";
import { Button } from "../ui/Button";

const frameworks = ["Next.js", "React", "Python", "FastAPI", "Node"];

interface UploadStepProps {
  onSelect: (folderName: string) => void;
}

export function UploadStep({ onSelect }: UploadStepProps) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const first = files[0];
      // Derive a folder-like name from the path or filename
      const path = (first as File & { webkitRelativePath?: string })
        .webkitRelativePath;
      const folderName = path
        ? path.split("/")[0]
        : first.name.replace(/\.[^.]+$/, "") || "my-app";
      onSelect(folderName);
    },
    [onSelect]
  );

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto w-full max-w-2xl"
    >
      <div className="mb-10 text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-4xl">
          Publish your application
        </h1>
        <p className="mt-3 text-zinc-400">
          Drop a folder. We handle the rest.
        </p>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`relative flex flex-col items-center justify-center rounded-3xl border-2 border-dashed px-8 py-20 transition-all duration-300 ${
          dragging
            ? "border-[#5b8def] bg-[#5b8def]/10 shadow-[0_0_60px_-20px_rgba(91,141,239,0.5)]"
            : "border-white/[0.1] bg-white/[0.02] hover:border-white/[0.18] hover:bg-white/[0.035]"
        }`}
      >
        <motion.div
          animate={{ scale: dragging ? 1.08 : 1 }}
          transition={{ type: "spring", stiffness: 300, damping: 20 }}
          className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.04]"
        >
          <Upload
            className={`h-7 w-7 transition-colors ${
              dragging ? "text-[#5b8def]" : "text-zinc-400"
            }`}
            strokeWidth={1.5}
          />
        </motion.div>

        <p className="text-lg font-medium text-zinc-200">
          Drag your application folder here
        </p>
        <p className="mt-2 text-sm text-zinc-500">OR</p>

        <div className="mt-5">
          <Button
            variant="secondary"
            onClick={() => {
              // Demo shortcut: if no folder picker, simulate selection
              if (inputRef.current) {
                inputRef.current.click();
              }
            }}
          >
            <FolderOpen className="h-4 w-4" />
            Select Folder
          </Button>
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            // @ts-expect-error webkitdirectory is non-standard but widely supported
            webkitdirectory=""
            directory=""
            multiple
            onChange={(e) => handleFiles(e.target.files)}
          />
        </div>

        {/* Demo helper for browsers that block folder picker in demos */}
        <button
          type="button"
          onClick={() => onSelect("runlet")}
          className="mt-6 text-xs text-zinc-600 underline-offset-2 transition-colors hover:text-zinc-400 hover:underline"
        >
          Use demo project: runlet
        </button>
      </div>

      <div className="mt-8">
        <p className="mb-3 text-center text-xs font-medium uppercase tracking-wider text-zinc-600">
          Supported frameworks
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {frameworks.map((fw) => (
            <div
              key={fw}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.06] bg-white/[0.02] px-3 py-1.5 text-sm text-zinc-400"
            >
              <Check className="h-3.5 w-3.5 text-[#3dd68c]" strokeWidth={2.5} />
              {fw}
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}
