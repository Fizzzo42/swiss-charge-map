import { loadOcpiStations } from "../server/ocpi.ts";
import { loadTeslaStations } from "../server/tesla.ts";
import type { Snapshot } from "../server/types.ts";

const SNAPSHOT_KEY = "snapshot";

interface AppEnv extends Env {
  TESLA_ACCESS_TOKEN?: string;
  REFRESH_SECRET?: string;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApi(request, env, url);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<AppEnv>;

async function handleApi(request: Request, env: AppEnv, url: URL): Promise<Response> {
  if (url.pathname === "/api/health") {
    return json({ ok: true });
  }

  if (url.pathname === "/api/stations" && request.method === "GET") {
    const cached = await env.STATIONS.get(SNAPSHOT_KEY);
    if (cached) return snapshotResponse(cached);
    try {
      return json(await rebuild(env));
    } catch (error) {
      console.error(JSON.stringify({ message: "station load failed", error: String(error) }));
      return json({ error: error instanceof Error ? error.message : "Could not load stations" }, 502);
    }
  }

  if (url.pathname === "/api/refresh" && request.method === "POST") {
    if (!(await refreshAuthorized(request, env.REFRESH_SECRET))) {
      return json({ error: "Unauthorized" }, 401);
    }
    try {
      return json(await rebuild(env));
    } catch (error) {
      console.error(JSON.stringify({ message: "refresh failed", error: String(error) }));
      const cached = await env.STATIONS.get(SNAPSHOT_KEY);
      if (cached) return snapshotResponse(cached);
      return json({ error: error instanceof Error ? error.message : "Could not refresh stations" }, 502);
    }
  }

  return json({ error: "Not found" }, 404);
}

async function rebuild(env: AppEnv): Promise<Snapshot> {
  const token = env.TESLA_ACCESS_TOKEN?.trim() || undefined;
  const [ocpi, tesla] = await Promise.all([loadOcpiStations(), loadTeslaStations(token)]);
  const snapshot: Snapshot = {
    generatedAt: new Date().toISOString(),
    sources: {
      ocpiLocations: ocpi.locationCount,
      ocpiTariffs: ocpi.tariffCount,
      teslaSites: tesla.stations.length,
      teslaPriceUpdatedAt: tesla.priceUpdatedAt,
      teslaPriceSource: tesla.priceSource,
    },
    stations: [...tesla.stations, ...ocpi.stations],
  };
  await env.STATIONS.put(SNAPSHOT_KEY, JSON.stringify(snapshot));
  return snapshot;
}

function snapshotResponse(cached: string): Response {
  return new Response(cached, {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

async function refreshAuthorized(request: Request, secret: string | undefined): Promise<boolean> {
  const expected = secret?.trim() ?? "";
  if (!expected) return false;
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  const provided = match?.[1] ?? "";
  return secretsMatch(provided, expected);
}

async function secretsMatch(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(left, right);
}
