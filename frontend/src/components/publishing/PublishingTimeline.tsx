"use client";

import { PublishingStage } from "@/components/publishing/PublishingStage";
import {
  PUBLISHING_STAGES,
  type PublishingStageState,
} from "@/lib/publishing-stages";

interface PublishingTimelineProps {
  states: PublishingStageState[];
}

export function PublishingTimeline({ states }: PublishingTimelineProps) {
  return (
    <ol
      className="mx-auto w-full max-w-md"
      aria-label="Publishing progress"
    >
      {PUBLISHING_STAGES.map((label, index) => (
        <PublishingStage
          key={label}
          label={label}
          state={states[index] ?? "pending"}
          index={index}
          isLast={index === PUBLISHING_STAGES.length - 1}
        />
      ))}
    </ol>
  );
}
