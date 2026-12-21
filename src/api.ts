import type { Snapshot } from "./types";

async function parse<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`);
  }
  return payload;
}

export async function getSession(): Promise<boolean> {
  const response = await fetch("/api/session");
  const payload = await parse<{ authenticated: boolean }>(response);
  return payload.authenticated;
}

export async function login(password: string): Promise<void> {
  await parse(
    await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    }),
  );
}

export async function loadStations(): Promise<Snapshot> {
  return parse<Snapshot>(await fetch("/api/stations"));
}

export async function refreshStations(): Promise<Snapshot> {
  return parse<Snapshot>(await fetch("/api/refresh", { method: "POST" }));
}
