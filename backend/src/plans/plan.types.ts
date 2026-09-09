export type PlanRecord = {
  id: string;
  key: string;
  displayName: string;
  maxProjects: number;
  maxTotalStorageBytes: number;
  maxUploadBytes: number;
  createdAt: string;
  updatedAt: string;
};

export type UserUsage = {
  projectCount: number;
  storageBytes: number;
};

export type AccountUsage = {
  plan: {
    key: string;
    displayName: string;
  };
  usage: {
    projects: number;
    storageBytes: number;
  };
  limits: {
    maxProjects: number;
    maxTotalStorageBytes: number;
    maxUploadBytes: number;
  };
  remainingProjects: number;
  remainingStorageBytes: number;
};
