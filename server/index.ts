import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import express from "express";
import { getSnapshot } from "./store.ts";

loadEnv();

const PORT = Number(process.env.PORT || 8787);

const app = express();
app.disable("x-powered-by");
app.use(express.json());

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

function authorizedRefresh(req: express.Request): boolean {
  const expected = process.env.REFRESH_SECRET?.trim() ?? "";
  if (!expected) return false;
  const header = req.header("authorization") ?? "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  const provided = match?.[1] ?? "";
  const left = createHash("sha256").update(provided).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/stations", async (_req, res) => {
  try {
    const snapshot = await getSnapshot();
    res.json(snapshot);
  } catch (error) {
    res.status(502).json({ error: error instanceof Error ? error.message : "Could not load stations" });
  }
});

app.post("/api/refresh", async (req, res) => {
  if (!authorizedRefresh(req)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const snapshot = await getSnapshot(true);
    res.json(snapshot);
  } catch (error) {
    res.status(502).json({ error: error instanceof Error ? error.message : "Could not refresh stations" });
  }
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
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
