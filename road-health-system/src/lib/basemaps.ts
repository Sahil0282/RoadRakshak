import type * as Leaflet from "leaflet";

/**
 * The map behind the roads, one per theme. All from Esri, because these need no
 * key: Carto now stamps "API KEY REQUIRED" on its tiles, and Stadia refuses
 * requests from any address that isn't registered with it.
 *
 * maxNativeZoom is the closest zoom each map is drawn for. Past it, Leaflet
 * enlarges the last tiles instead of asking for ones that don't exist.
 */
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";

const BASEMAPS = {
  light: { layers: ["Canvas/World_Light_Gray_Base", "Canvas/World_Light_Gray_Reference"], maxNativeZoom: 16, credit: "Esri, HERE, Garmin, OpenStreetMap contributors" },
  dark: { layers: ["Canvas/World_Dark_Gray_Base", "Canvas/World_Dark_Gray_Reference"], maxNativeZoom: 16, credit: "Esri, HERE, Garmin, OpenStreetMap contributors" },
  vintage: { layers: ["NatGeo_World_Map"], maxNativeZoom: 11, credit: "Esri, National Geographic, Garmin, HERE" },
  satellite: { layers: ["World_Imagery"], maxNativeZoom: 19, credit: "Esri, Maxar, Earthstar Geographics" },
} as const;

export function basemap(L: typeof Leaflet, theme: keyof typeof BASEMAPS): Leaflet.LayerGroup {
  const { layers, maxNativeZoom, credit } = BASEMAPS[theme];
  return L.layerGroup(
    layers.map((name, i) =>
      L.tileLayer(`${ESRI}/${name}/MapServer/tile/{z}/{y}/{x}`, {
        attribution: `&copy; ${credit}`,
        maxZoom: 19,
        maxNativeZoom,
        zIndex: i + 1,
      }),
    ),
  );
}
