/**
 * Lume plugin that keeps everything in your computer:
 *
 * - Serves the assets that LumeCMS loads from a CDN from disk.
 * - The CMS has no login and can write files, so it rejects requests started by
 *   other websites open in the same browser (CSRF and DNS rebinding) and removes
 *   the header that Lume adds in development to let any website read the pages.
 *
 * Use it after the CMS plugin, so it's the first middleware to run.
 */
import { extname } from "node:path";
import type Site from "@lumeland/core/site.ts";
import type { Middleware } from "@lumeland/core/server.ts";
import { CDN, readCdnFile } from "./cdn.ts";

const PREFIX = "/_cdn/";
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

export function localOnly() {
  return (site: Site) => {
    const server = site.getServer();
    const isLoopback = LOOPBACK.has(server.hostname);

    server.addEventListener(
      "start",
      () => {
        server.useFirst(guard(isLoopback), localAssets);
      },
      { once: true },
    );
  };
}

export function guard(isLoopback: boolean): Middleware {
  return async (request, next) => {
    const { host, hostname } = new URL(request.url);
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    const isRead = request.method === "GET" || request.method === "HEAD";

    // Another domain pointing to this computer
    if (isLoopback && !LOOPBACK.has(hostname)) {
      return forbidden();
    }

    if (!isRead && (site === "cross-site" || (origin && !sameHost(origin, host)))) {
      return forbidden();
    }

    const response = await next(request);
    try {
      response.headers.delete("access-control-allow-origin");
    } catch {
      // Immutable headers (redirects): they never have it
    }
    return response;
  };
}

function sameHost(origin: string, host: string): boolean {
  return URL.canParse(origin) && new URL(origin).host === host;
}

function forbidden(): Response {
  return new Response("Forbidden: this site only accepts requests from itself", { status: 403 });
}

const localAssets: Middleware = async (request, next) => {
  const { pathname } = new URL(request.url);

  if (pathname.startsWith(PREFIX)) {
    const content = await readCdnFile(decodeURIComponent(pathname.slice(PREFIX.length))).catch(
      () => undefined,
    );
    return content
      ? new Response(content, {
          headers: {
            "content-type": TYPES[extname(pathname)] ?? "application/octet-stream",
            "cache-control": "max-age=86400",
          },
        })
      : new Response("Not found", { status: 404 });
  }

  const response = await next(request);

  if (
    !pathname.startsWith("/admin") ||
    !/html|javascript/.test(response.headers.get("content-type") ?? "") ||
    !response.body
  ) {
    return response;
  }

  const body = (await response.text()).replaceAll(CDN, PREFIX);
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("etag");
  return new Response(body, { status: response.status, headers });
};
