import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadOcpiStations } from "./ocpi.ts";
import { currentTeslaPrice } from "./prices.ts";
import { inTimeWindow, zurichClock } from "./time.ts";
import { loadTeslaStations } from "./tesla.ts";
import type { Snapshot, Station } from "./types.ts";

const DATA_DIR = path.resolve("data");
const SNAPSHOT_PATH = path.join(DATA_DIR, "snapshot.json");
const MAX_AGE_MS = 20 * 60 * 1000;

let memory: Snapshot | null = null;
let inflight: Promise<Snapshot> | null = null;

function currentFromTou(station: Station): number | null {
  if (!station.tou.length) return station.priceKwh;
  const clock = zurichClock();
  const match = station.tou.find((window) => inTimeWindow(clock.minutes, window.start, window.end));
  return match?.priceKwh ?? station.priceKwh;
}

function refreshStationPrices(station: Station): Station {
  if (station.provider === "tesla") {
    const current = currentTeslaPrice({
      rates: station.priceKwh != null ? [station.priceKwh] : [],
      tou: station.tou.map((window) => ({
        start: window.start,
        end: window.end,
        rates: [window.priceKwh],
      })),
    });
    return { ...station, priceKwh: current.priceKwh ?? station.priceKwh };
  }
  return { ...station, priceKwh: currentFromTou(station) };
}

export async function getSnapshot(force = false): Promise<Snapshot> {
  if (!force && memory && Date.now() - Date.parse(memory.generatedAt) < MAX_AGE_MS) {
    return { ...memory, stations: memory.stations.map(refreshStationPrices) };
  }
  if (!force && !memory) {
    const cached = await readCache();
    if (cached) {
      memory = cached;
      if (Date.now() - Date.parse(cached.generatedAt) < MAX_AGE_MS) {
        return { ...cached, stations: cached.stations.map(refreshStationPrices) };
      }
    }
  }
  if (!inflight) inflight = rebuild().finally(() => {
    inflight = null;
  });
  return inflight;
}

async function readCache(): Promise<Snapshot | null> {
  try {
    const raw = await readFile(SNAPSHOT_PATH, "utf8");
    return JSON.parse(raw) as Snapshot;
  } catch {
    return null;
  }
}

async function rebuild(): Promise<Snapshot> {
  const token = process.env.TESLA_ACCESS_TOKEN?.trim() || undefined;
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
  memory = snapshot;
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(SNAPSHOT_PATH, JSON.stringify(snapshot));
  return snapshot;
}
