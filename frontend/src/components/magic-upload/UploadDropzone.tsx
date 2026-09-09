"use client";

import { useCallback, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Check, FileArchive, Upload } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MAX_UPLOAD_BYTES } from "@/types/upload";

const FRAMEWORKS = [
  "React",
  "Next.js",
  "Express",
  "NestJS",
  "FastAPI",
  "Flask",
  "Vite",
];

interface UploadDropzoneProps {
  onFile: (file: File) => void;
  disabled?: boolean;
  error?: string | null;
}

function formatMaxSize(): string {
  return `${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB`;
}

export function UploadDropzone({
  onFile,
  disabled = false,
  error = null,
}: UploadDropzoneProps) {
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const acceptFile = useCallback(
    (file: File | undefined) => {
      setLocalError(null);
      if (!file) return;

      const name = file.name.toLowerCase();
      if (!name.endsWith(".zip")) {
        setLocalError("Only ZIP files are supported.");
        return;
      }

      if (file.size > MAX_UPLOAD_BYTES) {
        setLocalError(`File too large. Maximum upload size is ${formatMaxSize()}.`);
        return;
      }

      onFile(file);
    },
    [onFile],
  );

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    acceptFile(event.dataTransfer.files[0]);
  };

  const displayError = localError ?? error;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto w-full max-w-2xl"
    >
      <div className="mb-10 text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-5xl md:leading-[1.1]">
          Publish your software in seconds.
        </h1>
        <p className="mx-auto mt-4 max-w-md text-base text-zinc-400 md:text-lg">
          Upload a ZIP containing your project.
          <br />
          Publy handles everything else.
        </p>
      </div>

      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`relative flex flex-col items-center justify-center rounded-3xl border-2 border-dashed px-8 py-20 transition-all duration-300 ${
          dragging
            ? "border-[#5b8def] bg-[#5b8def]/10 shadow-[0_0_60px_-20px_rgba(91,141,239,0.5)]"
            : "border-white/[0.1] bg-white/[0.02] hover:border-white/[0.18] hover:bg-white/[0.035]"
        } ${disabled ? "pointer-events-none opacity-60" : ""}`}
      >
        <motion.div
          animate={{ scale: dragging ? 1.08 : 1 }}
          transition={{ type: "spring", stiffness: 300, damping: 20 }}
          className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.04]"
        >
          {dragging ? (
            <FileArchive className="h-7 w-7 text-[#5b8def]" strokeWidth={1.5} />
          ) : (
            <Upload
              className="h-7 w-7 text-zinc-400"
              strokeWidth={1.5}
            />
          )}
        </motion.div>

        <p className="text-lg font-medium text-zinc-200">
          Drag your ZIP here
        </p>
        <p className="mt-2 text-sm text-zinc-500">ZIP only · up to {formatMaxSize()}</p>
        <p className="mt-4 text-sm text-zinc-600">or</p>

        <div className="mt-4">
          <Button
            variant="secondary"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            <FileArchive className="h-4 w-4" />
            Browse File
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            className="hidden"
            disabled={disabled}
            onChange={(event) => {
              acceptFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </div>
      </div>

      {displayError && (
        <motion.p
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 text-center text-sm text-red-300"
          role="alert"
        >
          {displayError}
        </motion.p>
      )}

      <div className="mt-10">
        <p className="mb-3 text-center text-xs font-medium uppercase tracking-wider text-zinc-600">
          Supported frameworks
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {FRAMEWORKS.map((framework) => (
            <div
              key={framework}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.06] bg-white/[0.02] px-3 py-1.5 text-sm text-zinc-400"
            >
              <Check className="h-3.5 w-3.5 text-[#3dd68c]" strokeWidth={2.5} />
              {framework}
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}
