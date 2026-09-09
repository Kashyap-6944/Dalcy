/**
 * Runtime proxy to the Publy backend.
 *
 * Implemented as a route handler instead of a next.config rewrite because
 * rewrites are frozen into the build manifest at `next build` time. Resolving
 * PUBLY_API_ORIGIN per request lets the same built image point at different
 * backends (e.g. host.docker.internal when the dashboard runs in a container).
 *
 * Streams request bodies so Magic Upload ZIP transfers (up to 250MB) are not
 * fully buffered in the Next.js process before reaching Express.
 */
import type { NextRequest } from "next/server";
import { apiOrigin } from "@/lib/api-origin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Allow long-running upload + deploy proxy calls in self-hosted / Node runtimes. */
export const maxDuration = 300;


type RouteContext = {
  params: Promise<{ path: string[] }>;
};

async function proxy(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  const { path } = await context.params;
  const target = `${apiOrigin()}/${path
    .map(encodeURIComponent)
    .join("/")}${request.nextUrl.search}`;

  const headers = new Headers();
  const contentType = request.headers.get("content-type");

  if (contentType) {
    headers.set("content-type", contentType);
  }

  headers.set("accept", request.headers.get("accept") ?? "application/json");

  const cookie = request.headers.get("cookie");
  if (cookie) {
    headers.set("cookie", cookie);
  }

  const authorization = request.headers.get("authorization");
  if (authorization) {
    headers.set("authorization", authorization);
  }

  const method = request.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";

  try {
    const upstream = await fetch(target, {
      method,
      headers,
      body: hasBody ? request.body : undefined,
      // Required by Node fetch when streaming a request body.
      ...(hasBody ? ({ duplex: "half" } as RequestInit) : {}),
      cache: "no-store",
    });

    const responseHeaders = new Headers();
    const upstreamContentType = upstream.headers.get("content-type");

    if (upstreamContentType) {
      responseHeaders.set("content-type", upstreamContentType);
    }

    for (const setCookie of upstream.headers.getSetCookie()) {
      responseHeaders.append("set-cookie", setCookie);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return Response.json(
      {
        success: false,
        error: `Could not reach the Publy backend at ${apiOrigin()}.`,
      },
      { status: 502 },
    );
  }
}

export {
  proxy as GET,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
};
