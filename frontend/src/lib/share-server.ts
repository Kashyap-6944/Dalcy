import type { ShareResolveResponse } from "@/types/share";
import { apiOrigin } from "@/lib/api-origin";

/** Server-side share resolve for OG metadata + Share Page SSR. */
export async function fetchShareServer(
  slug: string,
): Promise<ShareResolveResponse | null> {
  try {
    const response = await fetch(
      `${apiOrigin()}/share/${encodeURIComponent(slug)}`,
      { cache: "no-store" },
    );

    if (!response.ok) {
      return null;
    }

    return (await response.json()) as ShareResolveResponse;
  } catch {
    return null;
  }
}
