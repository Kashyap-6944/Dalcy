/**
 * Internal app proxy (rewritten from /p/<project> by middleware).
 *
 * HTML/JS path rewriting so Vite SPAs route under /p/<slug>/.
 * ALWAYS sanitize fetch() response headers — see proxy-fetch-headers.ts.
 * ALWAYS rewrite Location/Refresh so server redirects stay under /p/<slug>/.
 */
import type { NextRequest } from "next/server";
import {
  prepareUpstreamRequestHeaders,
  sanitizeFetchProxyResponseHeaders,
} from "@/lib/proxy-fetch-headers";
import {
  applyPublicPathResponseHeaders,
  isHtmlContentType,
  isJavaScriptContentType,
  rewriteHtmlForPublicPath,
  rewriteJsAssetPaths,
} from "@/lib/proxy-html-rewrite";
import { apiOrigin } from "@/lib/api-origin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;


type RouteContext = {
  params: Promise<{ project: string; path?: string[] }>;
};

async function proxyToApp(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  const { project, path: segments } = await context.params;
  const slug = decodeURIComponent(project ?? "").toLowerCase();

  if (!slug) {
    return Response.json(
      { success: false, error: "Project not found.", code: "PROJECT_NOT_FOUND" },
      { status: 404 },
    );
  }

  let suffix =
    segments && segments.length > 0
      ? `/${segments.map(encodeURIComponent).join("/")}`
      : "";
  if (suffix === "/socket.io" || suffix === "/engine.io") {
    suffix += "/";
  }
  const target = `${apiOrigin()}/proxy/${encodeURIComponent(slug)}${suffix}${request.nextUrl.search}`;

  const headers = prepareUpstreamRequestHeaders(request.headers);
  const method = request.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";

  try {
    const upstream = await fetch(target, {
      method,
      headers,
      body: hasBody ? request.body : undefined,
      ...(hasBody ? ({ duplex: "half" } as RequestInit) : {}),
      cache: "no-store",
      redirect: "manual",
    });

    const responseHeaders = applyPublicPathResponseHeaders(
      sanitizeFetchProxyResponseHeaders(upstream.headers),
      slug,
      request.nextUrl.origin,
    );
    const contentType = upstream.headers.get("content-type");

    if (method !== "HEAD" && isHtmlContentType(contentType)) {
      const html = await upstream.text();
      const rewritten = rewriteHtmlForPublicPath(html, slug);
      return new Response(rewritten, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }

    if (method !== "HEAD" && isJavaScriptContentType(contentType)) {
      const source = await upstream.text();
      const rewritten = rewriteJsAssetPaths(source, slug);
      return new Response(rewritten, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch {
    return Response.json(
      {
        success: false,
        error: `Could not reach the Publy proxy at ${apiOrigin()}.`,
        code: "BAD_GATEWAY",
      },
      { status: 502 },
    );
  }
}

export {
  proxyToApp as GET,
  proxyToApp as POST,
  proxyToApp as PUT,
  proxyToApp as PATCH,
  proxyToApp as DELETE,
  proxyToApp as OPTIONS,
  proxyToApp as HEAD,
};
