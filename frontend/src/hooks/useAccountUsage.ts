import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createUpgradeRequest,
  getAccountUsage,
  getUpgradeRequests,
} from "@/api/accountApi";

export const accountKeys = {
  usage: ["account", "usage"] as const,
  upgradeRequests: ["account", "upgrade-requests"] as const,
};

export function useAccountUsage(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;
  return useQuery({
    queryKey: accountKeys.usage,
    queryFn: getAccountUsage,
    enabled,
    retry: false,
    staleTime: 4_000,
    refetchInterval: enabled ? 5_000 : false,
  });
}

export function useUpgradeRequests(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;
  return useQuery({
    queryKey: accountKeys.upgradeRequests,
    queryFn: getUpgradeRequests,
    enabled,
    retry: false,
    staleTime: 5_000,
    refetchInterval: enabled ? 5_000 : false,
  });
}

export function useCreateUpgradeRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createUpgradeRequest,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.upgradeRequests });
      void queryClient.invalidateQueries({ queryKey: accountKeys.usage });
    },
  });
}
