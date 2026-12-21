import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { getSession, loadStations, login, refreshStations } from "./api";
import { MapView } from "./MapView";
import { searchPlaces } from "./places";
import {
  clockFor,
  formatClock,
  formatPrice,
  formatWhen,
  haversineKm,
  isFreePrice,
  livePrice,
  priceColor,
  zurichClock,
} from "./price";
import { defaultProviderFilters, PROVIDERS } from "./providers";
import { buildProviderStats } from "./stats";
import { StatsView } from "./StatsView";
import type { Filters, PlaceSuggestion, Snapshot, Station } from "./types";

const DEFAULT_FILTERS: Filters = {
  providers: defaultProviderFilters(),
  dcOnly: false,
  freeOnly: false,
  showUnknown: false,
  maxPrice: 1.2,
  query: "",
};

export default function App() {
  const [ready, setReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [selected, setSelected] = useState<Station | null>(null);
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);
  const [focusPos, setFocusPos] = useState<{ lat: number; lng: number } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(true);
  const [page, setPage] = useState<"map" | "stats">("map");
  const [dayOffset, setDayOffset] = useState(0);
  const [minutes, setMinutes] = useState(() => zurichClock().minutes);
  const [followNow, setFollowNow] = useState(true);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);

  const clock = useMemo(() => clockFor(dayOffset, minutes), [dayOffset, minutes]);
  const whenLabel = `${dayOffset === 0 ? "today" : "tomorrow"} ${formatClock(minutes)}`;

  useEffect(() => {
    getSession()
      .then(setAuthed)
      .catch(() => setAuthed(false))
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!authed) return;
    setLoading(true);
    loadStations()
      .then(setSnapshot)
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [authed]);

  useEffect(() => {
    if (!followNow) return;
    const tick = () => {
      setDayOffset(0);
      setMinutes(zurichClock().minutes);
    };
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, [followNow]);

  useEffect(() => {
    const query = filters.query.trim();
    if (query.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(() => {
      searchPlaces(query)
        .then(setSuggestions)
        .catch(() => setSuggestions([]));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [filters.query]);

  const pricedStations = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.stations.map((station) => ({ ...station, priceKwh: livePrice(station, clock) }));
  }, [snapshot, clock]);

  const stations = useMemo(() => {
    const query = filters.query.trim().toLowerCase();
    return pricedStations.filter((station) => {
      if (!filters.providers[station.provider]) return false;
      if (/teststation/i.test(station.name) && !filters.query.trim()) return false;
      if (filters.dcOnly && (station.powerKw ?? 0) < 43) return false;
      if (filters.freeOnly && !isFreePrice(station.priceKwh)) return false;
      if (!filters.showUnknown && station.priceKwh == null) return false;
      if (station.priceKwh != null && station.priceKwh > filters.maxPrice) return false;
      if (!query || focusPos) return true;
      return `${station.name} ${station.city} ${station.address} ${station.providerLabel}`
        .toLowerCase()
        .includes(query);
    });
  }, [pricedStations, filters, focusPos]);

  const origin = userPos ?? focusPos;
  const nearby = useMemo(() => {
    const point = origin ?? { lat: 46.8182, lng: 8.2275 };
    return [...stations]
      .map((station) => ({
        station,
        km: haversineKm(point.lat, point.lng, station.lat, station.lng),
      }))
      .sort((a, b) => {
        const priceA = a.station.priceKwh && a.station.priceKwh > 0.05 ? a.station.priceKwh : 99;
        const priceB = b.station.priceKwh && b.station.priceKwh > 0.05 ? b.station.priceKwh : 99;
        if (origin) {
          if (a.km <= 25 && b.km <= 25) return priceA - priceB || a.km - b.km;
          return a.km - b.km;
        }
        return priceA - priceB;
      })
      .slice(0, 40);
  }, [stations, origin]);

  const stats = useMemo(() => buildProviderStats(pricedStations, clock), [pricedStations, clock]);

  const onSelect = useCallback((station: Station) => {
    setSelected(station);
    setSheetOpen(true);
    setPage("map");
  }, []);

  function choosePlace(place: PlaceSuggestion) {
    setFocusPos({ lat: place.lat, lng: place.lng });
    setFilters({ ...filters, query: place.label });
    setSuggestions([]);
    setSearchOpen(false);
    setSelected(null);
    setPage("map");
  }

  async function onLogin(event: FormEvent) {
    event.preventDefault();
    setLoginError("");
    try {
      await login(password);
      setAuthed(true);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Login failed");
    }
  }

  async function onRefresh() {
    setLoading(true);
    setError("");
    try {
      setSnapshot(await refreshStations());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setLoading(false);
    }
  }

  function locate() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setUserPos({ lat: position.coords.latitude, lng: position.coords.longitude });
        setFocusPos(null);
      },
      () => setError("Location permission was denied."),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  if (!ready) return <div className="boot">Loading…</div>;

  if (!authed) {
    return (
      <main className="login">
        <form onSubmit={onLogin} className="login-card">
          <p className="eyebrow">Private map</p>
          <h1>Swiss Charge Map</h1>
          <p>Compare charging prices across Switzerland by place, network and time of day.</p>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoFocus
            />
          </label>
          {loginError ? <p className="error">{loginError}</p> : null}
          <button type="submit">Open map</button>
        </form>
      </main>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <p className="eyebrow">Model 3 charging</p>
          <h1>Swiss Charge Map</h1>
        </div>
        <div className="top-actions">
          <button type="button" className={page === "map" ? "on" : ""} onClick={() => setPage("map")}>
            Map
          </button>
          <button type="button" className={page === "stats" ? "on" : ""} onClick={() => setPage("stats")}>
            Prices
          </button>
          <button type="button" onClick={locate}>Near me</button>
          <button type="button" onClick={onRefresh} disabled={loading}>
            {loading ? "Updating…" : "Refresh"}
          </button>
        </div>
      </header>

      <section className="filters">
        <div className="search-wrap">
          <input
            className="search"
            placeholder="Search a place, city or station"
            value={filters.query}
            onChange={(event) => {
              setFocusPos(null);
              setSearchOpen(true);
              setFilters({ ...filters, query: event.target.value });
            }}
            onFocus={() => setSearchOpen(true)}
          />
          {searchOpen && suggestions.length ? (
            <div className="suggestions">
              {suggestions.map((place) => (
                <button key={place.id} type="button" onClick={() => choosePlace(place)}>
                  {place.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="chips">
          {PROVIDERS.map((provider) => (
            <button
              key={provider.id}
              type="button"
              className={filters.providers[provider.id] ? "chip on" : "chip"}
              onClick={() =>
                setFilters({
                  ...filters,
                  providers: { ...filters.providers, [provider.id]: !filters.providers[provider.id] },
                })
              }
            >
              {provider.label}
            </button>
          ))}
          <button
            type="button"
            className={filters.dcOnly ? "chip on" : "chip"}
            onClick={() => setFilters({ ...filters, dcOnly: !filters.dcOnly })}
          >
            Fast DC
          </button>
          <button
            type="button"
            className={filters.freeOnly ? "chip on" : "chip"}
            onClick={() => setFilters({ ...filters, freeOnly: !filters.freeOnly })}
          >
            Free
          </button>
          <button
            type="button"
            className={filters.showUnknown ? "chip on" : "chip"}
            onClick={() => setFilters({ ...filters, showUnknown: !filters.showUnknown })}
          >
            Unknown price
          </button>
        </div>
        <label className="price-filter">
          Max CHF/kWh
          <input
            type="range"
            min="0.2"
            max="1.2"
            step="0.01"
            value={filters.maxPrice}
            onChange={(event) => setFilters({ ...filters, maxPrice: Number(event.target.value) })}
          />
          <span>{filters.maxPrice.toFixed(2)}</span>
        </label>
        <div className="time-filter">
          <div className="day-toggle">
            <button
              type="button"
              className={dayOffset === 0 ? "chip on" : "chip"}
              onClick={() => {
                setFollowNow(false);
                setDayOffset(0);
              }}
            >
              Today
            </button>
            <button
              type="button"
              className={dayOffset === 1 ? "chip on" : "chip"}
              onClick={() => {
                setFollowNow(false);
                setDayOffset(1);
              }}
            >
              Tomorrow
            </button>
            <button
              type="button"
              className={followNow ? "chip on" : "chip"}
              onClick={() => setFollowNow(true)}
            >
              Now
            </button>
          </div>
          <label className="price-filter">
            Time
            <input
              type="range"
              min="0"
              max="1425"
              step="15"
              value={minutes - (minutes % 15)}
              onChange={(event) => {
                setFollowNow(false);
                setMinutes(Number(event.target.value));
              }}
            />
            <span>{formatClock(minutes)}</span>
          </label>
        </div>
        {error ? <p className="banner">{error}</p> : null}
      </section>

      {page === "stats" ? (
        <StatsView rows={stats} whenLabel={whenLabel} />
      ) : (
        <div className="stage">
          <MapView
            stations={stations}
            selectedId={selected?.id ?? null}
            userPos={userPos}
            focusPos={focusPos}
            onSelect={onSelect}
          />

          <aside className={sheetOpen ? "sheet open" : "sheet"}>
            <button type="button" className="sheet-toggle" onClick={() => setSheetOpen(!sheetOpen)}>
              {sheetOpen ? "Hide list" : "Show cheapest nearby"}
            </button>

            {selected ? (
              <article className="detail">
                <button type="button" className="text-btn" onClick={() => setSelected(null)}>
                  Back to list
                </button>
                <p className="eyebrow">{selected.providerLabel}</p>
                <h2>{selected.name}</h2>
                <p className="muted">{selected.address || selected.city}</p>
                <div className="price-hero" style={{ color: priceColor(selected.priceKwh) }}>
                  {formatPrice(selected.priceKwh)} <small>CHF/kWh at {formatClock(minutes)}</small>
                </div>
                <ul className="meta">
                  <li>{selected.powerKw ? `${Math.round(selected.powerKw)} kW` : "Power unknown"}</li>
                  <li>{selected.plugs.join(" · ") || "Plug unknown"}</li>
                  <li>
                    {selected.provider === "tesla"
                      ? `${selected.total} stalls`
                      : `${selected.available}/${selected.total} free`}
                  </li>
                </ul>
                {selected.fees.length ? (
                  <p className="fees">{selected.fees.join(" · ")}</p>
                ) : null}
                {selected.tou.length ? (
                  <div className="tou">
                    {selected.tou.map((window) => (
                      <div key={`${window.start}-${window.end}-${window.priceKwh}-${(window.days ?? []).join(",")}`}>
                        <span>
                          {window.start}–{window.end}
                          {window.days?.length ? ` · ${window.days.map((day) => day.slice(0, 3)).join(" ")}` : ""}
                        </span>
                        <strong>{window.priceKwh.toFixed(2)}</strong>
                      </div>
                    ))}
                  </div>
                ) : null}
                <p className="muted small">
                  Price source: {selected.priceSource}
                  {selected.priceUpdatedAt ? ` · ${formatWhen(selected.priceUpdatedAt)}` : ""}
                </p>
                <a className="navigate" href={selected.mapsUrl} target="_blank" rel="noreferrer">
                  Navigate
                </a>
              </article>
            ) : (
              <>
                <div className="sheet-head">
                  <h2>{origin ? "Cheapest within 25 km" : "Cheapest now"}</h2>
                  <p className="muted">
                    {stations.length} stations shown · {whenLabel}
                  </p>
                </div>
                <div className="list">
                  {nearby.map(({ station, km }) => (
                    <button
                      key={station.id}
                      type="button"
                      className="row"
                      onClick={() => setSelected(station)}
                    >
                      <span className="dot" style={{ background: priceColor(station.priceKwh) }} />
                      <span className="row-main">
                        <strong>{station.name}</strong>
                        <small>
                          {station.providerLabel}
                          {station.city ? ` · ${station.city}` : ""}
                          {origin ? ` · ${km.toFixed(1)} km` : ""}
                        </small>
                      </span>
                      <span className="row-price">{formatPrice(station.priceKwh)}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      <footer className="status">
        {snapshot
          ? `Updated ${formatWhen(snapshot.generatedAt)} · Tesla prices: ${snapshot.sources.teslaPriceSource}${
              snapshot.sources.teslaPriceUpdatedAt ? ` (${formatWhen(snapshot.sources.teslaPriceUpdatedAt)})` : ""
            }`
          : loading
            ? "Loading stations…"
            : "No data yet"}
      </footer>
    </div>
  );
}
