import { loadOcpiStations } from "../server/ocpi.ts";
import { loadTeslaStations } from "../server/tesla.ts";
import type { Snapshot } from "../server/types.ts";

const COOKIE = "scm_session";
const SNAPSHOT_KEY = "snapshot";
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

interface AppEnv extends Env {
  TESLA_ACCESS_TOKEN?: string;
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

  if (url.pathname === "/api/login" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { password?: string };
    const password = String(body.password ?? "");
    if (!(await secretsMatch(password, env.APP_PASSWORD))) {
      return json({ error: "Wrong password" }, 401);
    }
    const session = await makeSession(env.SESSION_SECRET);
    return json(
      { ok: true },
      200,
      {
        "Set-Cookie": `${COOKIE}=${session}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_MS / 1000}`,
      },
    );
  }

  if (url.pathname === "/api/logout" && request.method === "POST") {
    return json(
      { ok: true },
      200,
      { "Set-Cookie": `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0` },
    );
  }

  if (url.pathname === "/api/session") {
    return json({ authenticated: await validSession(readCookie(request, COOKIE), env.SESSION_SECRET) });
  }

  if (!(await validSession(readCookie(request, COOKIE), env.SESSION_SECRET))) {
    return json({ error: "Authentication required" }, 401);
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

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

async function hmac(secret: string, value: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function makeSession(secret: string): Promise<string> {
  const payload = `ok.${Date.now()}`;
  return `${payload}.${toHex(await hmac(secret, payload))}`;
}

async function validSession(token: string | undefined, secret: string): Promise<boolean> {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "ok") return false;
  const issuedAt = Number(parts[1]);
  if (!Number.isFinite(issuedAt) || Date.now() - issuedAt > SESSION_MAX_AGE_MS) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = toHex(await hmac(secret, payload));
  return secretsMatch(expected, parts[2] ?? "");
}

async function secretsMatch(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(left, right);
}
