"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, Save } from "lucide-react";
import { getApiErrorMessage } from "@/api/deploymentApi";
import { Button } from "@/components/ui/Button";
import { useUpdateProjectMetadata } from "@/hooks/useProjects";
import type { Project } from "@/types/project";

interface ProjectMetadataEditorProps {
  project: Project;
}

/** Edit Share Page presentation — title, description, author, icon, cover. */
export function ProjectMetadataEditor({ project }: ProjectMetadataEditorProps) {
  const updateMutation = useUpdateProjectMetadata(project.projectId);
  const [title, setTitle] = useState(project.title ?? "");
  const [description, setDescription] = useState(project.description ?? "");
  const [publishedBy, setPublishedBy] = useState(project.publishedBy ?? "");
  const [icon, setIcon] = useState(project.icon ?? "");
  const [cover, setCover] = useState(project.cover ?? "");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setTitle(project.title ?? "");
    setDescription(project.description ?? "");
    setPublishedBy(project.publishedBy ?? "");
    setIcon(project.icon ?? "");
    setCover(project.cover ?? "");
  }, [
    project.projectId,
    project.title,
    project.description,
    project.publishedBy,
    project.icon,
    project.cover,
  ]);

  useEffect(() => {
    if (!saved) return;
    const id = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(id);
  }, [saved]);

  const save = () => {
    updateMutation.mutate(
      {
        title: title.trim() || null,
        description: description.trim() || null,
        publishedBy: publishedBy.trim() || null,
        icon: icon.trim() || null,
        cover: cover.trim() || null,
      },
      {
        onSuccess: () => setSaved(true),
      },
    );
  };

  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-600">
            Share Page
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            How this project appears when someone opens your share link.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={save}
          disabled={updateMutation.isPending}
        >
          {updateMutation.isPending ? (
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          {saved ? "Saved" : "Save"}
        </Button>
      </div>

      <div className="mt-4 space-y-3">
        <Field
          label="Title"
          value={title}
          onChange={setTitle}
          placeholder={project.name}
        />
        <Field
          label="Description"
          value={description}
          onChange={setDescription}
          placeholder="No description provided."
          multiline
        />
        <Field
          label="Published by"
          value={publishedBy}
          onChange={setPublishedBy}
          placeholder="Publy"
        />
        <Field
          label="Icon"
          value={icon}
          onChange={setIcon}
          placeholder="logo.png or https://…"
        />
        <Field
          label="Cover"
          value={cover}
          onChange={setCover}
          placeholder="cover.png or https://…"
        />
      </div>

      {updateMutation.isError && (
        <p className="mt-3 text-xs text-red-300" role="alert">
          {getApiErrorMessage(updateMutation.error)}
        </p>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  multiline = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
}) {
  const classes =
    "mt-1 w-full rounded-lg border border-white/[0.08] bg-[#050506] px-3 py-2 text-sm text-zinc-200 outline-none transition-colors placeholder:text-zinc-600 focus:border-[#5b8def]/40";

  return (
    <label className="block">
      <span className="text-[11px] font-medium text-zinc-500">{label}</span>
      {multiline ? (
        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          rows={3}
          className={`${classes} resize-none`}
        />
      ) : (
        <input
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className={classes}
        />
      )}
    </label>
  );
}
