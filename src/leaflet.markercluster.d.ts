import "leaflet";

declare module "leaflet" {
  class MarkerClusterGroup extends FeatureGroup {
    clearLayers(): this;
    addLayer(layer: Layer): this;
  }

  function markerClusterGroup(options?: {
    showCoverageOnHover?: boolean;
    maxClusterRadius?: number;
  }): MarkerClusterGroup;
}
