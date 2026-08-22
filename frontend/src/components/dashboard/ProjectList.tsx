import { ProjectCard } from "@/components/dashboard/ProjectCard";
import type { Project } from "@/types/project";

interface ProjectListProps {
  projects: Project[];
  onOpenProject: (projectId: string) => void;
}

export function ProjectList({ projects, onOpenProject }: ProjectListProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {projects.map((project) => (
        <ProjectCard
          key={project.projectId}
          project={project}
          onOpen={() => onOpenProject(project.projectId)}
        />
      ))}
    </div>
  );
}
