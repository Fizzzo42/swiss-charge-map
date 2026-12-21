import { useEffect, useRef } from "react";
import L from "leaflet";
import { MarkerClusterGroup } from "leaflet.markercluster";
import { formatPrice, priceColor } from "./price";
import type { Station } from "./types";

type Props = {
  stations: Station[];
  selectedId: string | null;
  userPos: { lat: number; lng: number } | null;
  focusPos: { lat: number; lng: number } | null;
  onSelect: (station: Station) => void;
};

export function MapView({ stations, selectedId, userPos, focusPos, onSelect }: Props) {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const leafletRef = useRef<L.Map | null>(null);
  const clusterRef = useRef<MarkerClusterGroup | null>(null);
  const userMarkerRef = useRef<L.CircleMarker | null>(null);
  const focusMarkerRef = useRef<L.CircleMarker | null>(null);

  useEffect(() => {
    if (!mapRef.current || leafletRef.current) return;
    const map = L.map(mapRef.current, { zoomControl: false }).setView([46.8182, 8.2275], 8);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    }).addTo(map);
    leafletRef.current = map;
    clusterRef.current = new MarkerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 48,
    });
    map.addLayer(clusterRef.current as unknown as L.Layer);
    const resize = () => map.invalidateSize();
    requestAnimationFrame(resize);
    window.addEventListener("resize", resize);
    const observer = new ResizeObserver(resize);
    observer.observe(mapRef.current);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      map.remove();
      leafletRef.current = null;
      clusterRef.current = null;
    };
  }, []);

  useEffect(() => {
    const cluster = clusterRef.current;
    if (!cluster) return;
    cluster.clearLayers();
    for (const station of stations) {
      const marker = L.marker([station.lat, station.lng], {
        icon: L.divIcon({
          className: "price-marker-wrap",
          html: `<div class="price-marker${selectedId === station.id ? " selected" : ""}" style="background:${priceColor(station.priceKwh)}">${formatPrice(station.priceKwh)}</div>`,
          iconSize: [46, 24],
          iconAnchor: [23, 12],
        }),
      });
      marker.on("click", () => onSelect(station));
      cluster.addLayer(marker);
    }
  }, [stations, selectedId, onSelect]);

  useEffect(() => {
    const map = leafletRef.current;
    if (!map || !userPos) return;
    if (userMarkerRef.current) userMarkerRef.current.remove();
    userMarkerRef.current = L.circleMarker([userPos.lat, userPos.lng], {
      radius: 8,
      color: "#10231c",
      fillColor: "#d7f26a",
      fillOpacity: 1,
      weight: 2,
    }).addTo(map);
    map.setView([userPos.lat, userPos.lng], 12);
  }, [userPos]);

  useEffect(() => {
    const map = leafletRef.current;
    if (!map || !focusPos) return;
    if (focusMarkerRef.current) focusMarkerRef.current.remove();
    focusMarkerRef.current = L.circleMarker([focusPos.lat, focusPos.lng], {
      radius: 8,
      color: "#10231c",
      fillColor: "#7dd3fc",
      fillOpacity: 1,
      weight: 2,
    }).addTo(map);
    map.setView([focusPos.lat, focusPos.lng], 13);
  }, [focusPos]);

  useEffect(() => {
    const map = leafletRef.current;
    const station = stations.find((item) => item.id === selectedId);
    if (!map || !station) return;
    map.panTo([station.lat, station.lng]);
  }, [selectedId, stations]);

  return <div ref={mapRef} className="map" />;
}
