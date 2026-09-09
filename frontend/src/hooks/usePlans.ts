import { useQuery } from "@tanstack/react-query";
import { getPublicPlans } from "@/api/plansApi";

export const planKeys = {
  all: ["plans"] as const,
};

export function usePublicPlans() {
  return useQuery({
    queryKey: planKeys.all,
    queryFn: getPublicPlans,
    staleTime: 60_000,
  });
}
