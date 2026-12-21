import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import cookieParser from "cookie-parser";
import express from "express";
import { getSnapshot } from "./store.ts";

loadEnv();

const PORT = Number(process.env.PORT || 8787);
const PASSWORD = process.env.APP_PASSWORD || "change-me";
const SESSION_SECRET = process.env.SESSION_SECRET || randomBytes(32).toString("hex");
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const COOKIE = "scm_session";

const app = express();
app.disable("x-powered-by");
app.use(express.json());
app.use(cookieParser());

function loadEnv() {
  const envPath = path.resolve(".env");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim();
    if (!(key in process.env)) process.env[key] = value;
  }
}

function sign(value: string): string {
  return createHmac("sha256", SESSION_SECRET).update(value).digest("hex");
}

function makeSession(): string {
  const payload = `ok.${Date.now()}`;
  return `${payload}.${sign(payload)}`;
}

function validSession(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const issuedAt = Number(parts[1]);
  if (!Number.isFinite(issuedAt) || Date.now() - issuedAt > SESSION_MAX_AGE_MS) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = sign(payload);
  const actual = parts[2];
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(actual)) && parts[0] === "ok";
}

function cookieSecure(req: express.Request): boolean {
  return req.secure || req.headers["x-forwarded-proto"] === "https";
}

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (validSession(req.cookies?.[COOKIE])) {
    next();
    return;
  }
  res.status(401).json({ error: "Authentication required" });
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/login", (req, res) => {
  const password = String(req.body?.password ?? "");
  const left = createHmac("sha256", SESSION_SECRET).update(password).digest();
  const right = createHmac("sha256", SESSION_SECRET).update(PASSWORD).digest();
  if (!timingSafeEqual(left, right)) {
    res.status(401).json({ error: "Wrong password" });
    return;
  }
  res.cookie(COOKIE, makeSession(), {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure(req),
    maxAge: SESSION_MAX_AGE_MS,
  });
  res.json({ ok: true });
});

app.post("/api/logout", (_req, res) => {
  res.clearCookie(COOKIE);
  res.json({ ok: true });
});

app.get("/api/session", (req, res) => {
  res.json({ authenticated: validSession(req.cookies?.[COOKIE]) });
});

app.get("/api/stations", requireAuth, async (_req, res) => {
  try {
    const snapshot = await getSnapshot();
    res.json(snapshot);
  } catch (error) {
    res.status(502).json({ error: error instanceof Error ? error.message : "Could not load stations" });
  }
});

app.post("/api/refresh", requireAuth, async (_req, res) => {
  try {
    const snapshot = await getSnapshot(true);
    res.json(snapshot);
  } catch (error) {
    res.status(502).json({ error: error instanceof Error ? error.message : "Could not refresh stations" });
  }
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve("dist");
  app.use(express.static(dist));
  app.get(/.*/, (_req, res) => {
    res.sendFile(path.join(dist, "index.html"));
  });
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Swiss Charge Map API on http://127.0.0.1:${PORT}`);
  getSnapshot().catch((error) => {
    console.error("Initial station load failed:", error);
  });
});
