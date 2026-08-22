import { deploymentClient } from "@/api/deploymentApi";
import type { ShareResolveResponse } from "@/types/share";

/** Resolve a permanent project share slug — same backend the /p/[slug] page uses. */
export async function resolveShare(
  slug: string,
): Promise<ShareResolveResponse> {
  const { data } = await deploymentClient.get<ShareResolveResponse>(
    `/share/${encodeURIComponent(slug)}`,
  );
  return data;
}
