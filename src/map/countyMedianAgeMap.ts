import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface CountyAgeRow {
  fips: string;
  name: string;
  county: string;
  state: string;
  stateCode: string;
  medianAge: number;
  marginOfError: number | null;
}

interface CountyAgeDataset {
  source: string;
  sourceUrl: string;
  geographyUrl: string;
  year: number;
  variable: string;
  count: number;
  minMedianAge: number;
  maxMedianAge: number;
  counties: CountyAgeRow[];
}

interface CountyFeatureProperties {
  GEOID: string;
  NAME: string;
  NAMELSAD: string;
  STUSPS: string;
  STATEFP: string;
  COUNTYFP: string;
}

type CountyFeature = GeoJSON.Feature<GeoJSON.Geometry, CountyFeatureProperties>;
type CountyFeatureCollection = GeoJSON.FeatureCollection<GeoJSON.Geometry, CountyFeatureProperties>;
type SortMode = "state" | "age-desc" | "age-asc" | "county";

const publicBaseUrl = import.meta.env.BASE_URL;
const countyDataUrl = `${publicBaseUrl}data/county-median-age-2024.json`;
const countyBoundaryUrl = `${publicBaseUrl}data/us-counties-2024.geojson`;
const gradientStops = ["#2f80ed", "#23b99a", "#f2c94c", "#eb6a55", "#8f2d56"];

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const hexToRgb = (hex: string): [number, number, number] => {
  const normalized = hex.replace("#", "");
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16)
  ];
};

const rgbToHex = ([red, green, blue]: [number, number, number]): string =>
  `#${[red, green, blue].map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;

export const colorForMedianAge = (age: number, minAge: number, maxAge: number): string => {
  const normalized = clamp((age - minAge) / (maxAge - minAge || 1), 0, 1);
  const scaled = normalized * (gradientStops.length - 1);
  const stopIndex = Math.min(gradientStops.length - 2, Math.floor(scaled));
  const localProgress = scaled - stopIndex;
  const start = hexToRgb(gradientStops[stopIndex]);
  const end = hexToRgb(gradientStops[stopIndex + 1]);

  return rgbToHex([
    start[0] + (end[0] - start[0]) * localProgress,
    start[1] + (end[1] - start[1]) * localProgress,
    start[2] + (end[2] - start[2]) * localProgress
  ]);
};

export const formatAge = (age: number): string => `${age.toFixed(1)} years`;

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const center = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[center - 1] + sorted[center]) / 2 : sorted[center];
};

const compareCountyRows = (sortMode: SortMode, a: CountyAgeRow, b: CountyAgeRow): number => {
  if (sortMode === "age-desc") return b.medianAge - a.medianAge || a.name.localeCompare(b.name);
  if (sortMode === "age-asc") return a.medianAge - b.medianAge || a.name.localeCompare(b.name);
  if (sortMode === "county") return a.county.localeCompare(b.county) || a.state.localeCompare(b.state);
  return a.state.localeCompare(b.state) || a.county.localeCompare(b.county);
};

const mapboxToken = import.meta.env.VITE_MAPBOX_TOKEN;

export class CountyMedianAgeMapApp {
  private dataset?: CountyAgeDataset;
  private rows: CountyAgeRow[] = [];
  private rowsByFips = new Map<string, CountyAgeRow>();
  private layerByFips = new Map<string, L.Layer>();
  private map?: L.Map;
  private geoJsonLayer?: L.GeoJSON<CountyFeatureProperties>;
  private selectedFips?: string;
  private searchTerm = "";
  private sortMode: SortMode = "state";

  constructor(private readonly root: HTMLElement) {
    document.title = "US County Median Age Map";
    this.root.dataset.experience = "county-age-map";
    this.renderShell();
    this.bindUi();
    void this.load();
  }

  private async load(): Promise<void> {
    this.setStatus("Loading county age data and boundaries...");

    try {
      const [dataset, boundaries] = await Promise.all([
        this.fetchJson<CountyAgeDataset>(countyDataUrl),
        this.fetchJson<CountyFeatureCollection>(countyBoundaryUrl)
      ]);

      this.dataset = dataset;
      this.rows = dataset.counties;
      this.rowsByFips = new Map(this.rows.map((row) => [row.fips, row]));
      this.updateSummary();
      this.renderTable();
      this.renderMap(boundaries);
      this.setStatus(`${dataset.count.toLocaleString()} counties loaded from ACS ${dataset.year}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown load failure.";
      this.setStatus(`Unable to load map data. ${message}`);
    }
  }

  private async fetchJson<T>(url: string): Promise<T> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} returned ${response.status}.`);
    return (await response.json()) as T;
  }

  private renderShell(): void {
    this.root.innerHTML = `<main class="county-map-app">
      <header class="county-map-header">
        <div class="county-map-heading">
          <p class="map-eyebrow">ACS 2020-2024 5-year estimates</p>
          <h1>US County Median Age</h1>
          <p>Interactive county map colored by median age, using Census county-equivalent boundaries and ACS detailed table B01002.</p>
        </div>
        <dl class="county-map-stats" aria-label="Median age summary">
          <div><dt>Counties</dt><dd data-summary="count">...</dd></div>
          <div><dt>Youngest</dt><dd data-summary="youngest">...</dd></div>
          <div><dt>Median County</dt><dd data-summary="median">...</dd></div>
          <div><dt>Oldest</dt><dd data-summary="oldest">...</dd></div>
        </dl>
      </header>

      <section class="county-map-tools" aria-label="Map controls">
        <label>
          <span>Search</span>
          <input class="county-search" type="search" placeholder="County, state, or FIPS" autocomplete="off" />
        </label>
        <label>
          <span>Sort table</span>
          <select class="county-sort">
            <option value="state">State then county</option>
            <option value="age-desc">Oldest first</option>
            <option value="age-asc">Youngest first</option>
            <option value="county">County name</option>
          </select>
        </label>
        <button class="county-clear" type="button">Clear</button>
        <p class="county-status" role="status" aria-live="polite">Loading...</p>
      </section>

      <section class="county-map-stage" aria-label="Interactive median age map">
        <div class="county-map-canvas" id="county-age-map" role="application" aria-label="Map of US county median age"></div>
        <aside class="county-map-detail" aria-live="polite">
          <span>Selected County</span>
          <strong data-selected="name">Hover or select a county</strong>
          <dl>
            <div><dt>Median age</dt><dd data-selected="age">...</dd></div>
            <div><dt>Margin of error</dt><dd data-selected="moe">...</dd></div>
            <div><dt>FIPS</dt><dd data-selected="fips">...</dd></div>
          </dl>
        </aside>
        <div class="county-map-legend" aria-label="Median age color legend">
          <span data-legend="min">Younger</span>
          <i></i>
          <span data-legend="max">Older</span>
        </div>
      </section>

      <section class="county-table-section" aria-label="County median age table">
        <div class="county-table-heading">
          <div>
            <p class="map-eyebrow">Data table</p>
            <h2>County Median Age</h2>
          </div>
          <p data-table-count>0 counties</p>
        </div>
        <div class="county-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">County</th>
                <th scope="col">State</th>
                <th scope="col">Median age</th>
                <th scope="col">MOE</th>
                <th scope="col">FIPS</th>
              </tr>
            </thead>
            <tbody class="county-table-body"></tbody>
          </table>
        </div>
        <p class="county-source">
          Source: U.S. Census Bureau ACS 2020-2024 5-year detailed table B01002, joined to 2024 Census cartographic county boundaries. Map tiles by Mapbox.
        </p>
      </section>
    </main>`;
  }

  private bindUi(): void {
    this.root.querySelector<HTMLInputElement>(".county-search")?.addEventListener("input", (event) => {
      const input = event.target as HTMLInputElement;
      this.searchTerm = input.value.trim().toLowerCase();
      this.renderTable();
    });

    this.root.querySelector<HTMLSelectElement>(".county-sort")?.addEventListener("change", (event) => {
      const select = event.target as HTMLSelectElement;
      this.sortMode = select.value as SortMode;
      this.renderTable();
    });

    this.root.querySelector<HTMLButtonElement>(".county-clear")?.addEventListener("click", () => {
      const search = this.root.querySelector<HTMLInputElement>(".county-search");
      const sort = this.root.querySelector<HTMLSelectElement>(".county-sort");
      if (search) search.value = "";
      if (sort) sort.value = "state";
      this.searchTerm = "";
      this.sortMode = "state";
      this.selectedFips = undefined;
      this.updateSelectedCounty(undefined);
      this.renderTable();
      this.geoJsonLayer?.resetStyle();
    });

    this.root.querySelector<HTMLTableSectionElement>(".county-table-body")?.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-fips]");
      if (!button) return;
      this.selectCounty(button.dataset.fips, { panToCounty: true });
    });
  }

  private renderMap(boundaries: CountyFeatureCollection): void {
    const mapElement = this.root.querySelector<HTMLElement>("#county-age-map");
    if (!mapElement || !this.dataset) return;

    this.map = L.map(mapElement, {
      preferCanvas: true,
      zoomControl: false,
      minZoom: 3,
      maxBoundsViscosity: 0.45
    }).setView([39.5, -98.35], 4);

    L.control.zoom({ position: "topright" }).addTo(this.map);
    if (mapboxToken) {
      L.tileLayer(`https://api.mapbox.com/styles/v1/mapbox/light-v11/tiles/{z}/{x}/{y}?access_token=${mapboxToken}`, {
        tileSize: 512,
        zoomOffset: -1,
        maxZoom: 12,
        attribution:
          'Map data &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, imagery &copy; <a href="https://www.mapbox.com/">Mapbox</a>'
      }).addTo(this.map);
    } else {
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 12,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(this.map);
    }

    this.geoJsonLayer = L.geoJSON(boundaries, {
      filter: (feature): feature is CountyFeature => Boolean(this.rowsByFips.get(feature.properties.GEOID)),
      style: (feature) => this.styleCounty(feature as CountyFeature),
      onEachFeature: (feature, layer) => this.bindCountyFeature(feature as CountyFeature, layer)
    }).addTo(this.map);

    this.map.fitBounds(this.geoJsonLayer.getBounds(), { padding: [16, 16] });
  }

  private styleCounty(feature: CountyFeature): L.PathOptions {
    const row = this.rowsByFips.get(feature.properties.GEOID);
    const isSelected = row?.fips === this.selectedFips;
    return {
      color: isSelected ? "#111827" : "#ffffff",
      weight: isSelected ? 1.6 : 0.45,
      opacity: isSelected ? 0.95 : 0.72,
      fillColor:
        row && this.dataset ? colorForMedianAge(row.medianAge, this.dataset.minMedianAge, this.dataset.maxMedianAge) : "#cbd5e1",
      fillOpacity: isSelected ? 0.94 : 0.82
    };
  }

  private bindCountyFeature(feature: CountyFeature, layer: L.Layer): void {
    const row = this.rowsByFips.get(feature.properties.GEOID);
    if (!row) return;

    this.layerByFips.set(row.fips, layer);
    layer.bindTooltip(`<b>${escapeHtml(row.name)}</b><br>${formatAge(row.medianAge)}`, {
      sticky: true,
      opacity: 0.95
    });

    layer.on("mouseover", () => {
      this.updateSelectedCounty(row);
      if (layer instanceof L.Path && row.fips !== this.selectedFips) {
        layer.setStyle({ weight: 1.2, fillOpacity: 0.94 });
        layer.bringToFront();
      }
    });

    layer.on("mouseout", () => {
      if (row.fips === this.selectedFips) return;
      this.geoJsonLayer?.resetStyle(layer);
      this.updateSelectedCounty(this.selectedFips ? this.rowsByFips.get(this.selectedFips) : undefined);
    });

    layer.on("click", () => this.selectCounty(row.fips, { panToCounty: false }));
  }

  private selectCounty(fips: string | undefined, options: { panToCounty: boolean }): void {
    if (!fips) return;
    const row = this.rowsByFips.get(fips);
    const layer = this.layerByFips.get(fips);
    if (!row || !layer) return;

    const previousLayer = this.selectedFips ? this.layerByFips.get(this.selectedFips) : undefined;
    this.selectedFips = fips;
    if (previousLayer) this.geoJsonLayer?.resetStyle(previousLayer);
    if (layer instanceof L.Path) {
      layer.setStyle({ color: "#111827", weight: 1.8, opacity: 1, fillOpacity: 0.96 });
      layer.bringToFront();
    }
    if (options.panToCounty && this.map && "getBounds" in layer) {
      this.map.fitBounds((layer as L.Polygon).getBounds(), { maxZoom: 7, padding: [28, 28] });
    }

    this.updateSelectedCounty(row);
    this.renderTable();
  }

  private updateSummary(): void {
    if (!this.dataset) return;

    const youngest = this.rows.reduce((best, row) => (row.medianAge < best.medianAge ? row : best), this.rows[0]);
    const oldest = this.rows.reduce((best, row) => (row.medianAge > best.medianAge ? row : best), this.rows[0]);
    const medianAge = median(this.rows.map((row) => row.medianAge));
    this.setSummary("count", this.dataset.count.toLocaleString());
    this.setSummary("youngest", `${youngest.name} · ${formatAge(youngest.medianAge)}`);
    this.setSummary("median", formatAge(medianAge));
    this.setSummary("oldest", `${oldest.name} · ${formatAge(oldest.medianAge)}`);
    this.setLegend("min", formatAge(this.dataset.minMedianAge));
    this.setLegend("max", formatAge(this.dataset.maxMedianAge));
  }

  private visibleRows(): CountyAgeRow[] {
    const filtered = this.searchTerm
      ? this.rows.filter((row) => {
          const haystack = `${row.name} ${row.county} ${row.state} ${row.stateCode} ${row.fips}`.toLowerCase();
          return haystack.includes(this.searchTerm);
        })
      : this.rows;

    return [...filtered].sort((a, b) => compareCountyRows(this.sortMode, a, b));
  }

  private renderTable(): void {
    const body = this.root.querySelector<HTMLTableSectionElement>(".county-table-body");
    const count = this.root.querySelector<HTMLElement>("[data-table-count]");
    if (!body || !count) return;

    const rows = this.visibleRows();
    count.textContent = `${rows.length.toLocaleString()} ${rows.length === 1 ? "county" : "counties"}`;
    body.innerHTML = rows
      .map(
        (row) => `<tr class="${row.fips === this.selectedFips ? "is-selected" : ""}">
          <th scope="row"><button type="button" data-fips="${escapeHtml(row.fips)}">${escapeHtml(row.county)}</button></th>
          <td>${escapeHtml(row.state)}</td>
          <td>${row.medianAge.toFixed(1)}</td>
          <td>${row.marginOfError === null ? "n/a" : `±${row.marginOfError.toFixed(1)}`}</td>
          <td>${escapeHtml(row.fips)}</td>
        </tr>`
      )
      .join("");
  }

  private updateSelectedCounty(row: CountyAgeRow | undefined): void {
    const name = this.root.querySelector<HTMLElement>("[data-selected='name']");
    const age = this.root.querySelector<HTMLElement>("[data-selected='age']");
    const moe = this.root.querySelector<HTMLElement>("[data-selected='moe']");
    const fips = this.root.querySelector<HTMLElement>("[data-selected='fips']");
    if (!name || !age || !moe || !fips) return;

    name.textContent = row?.name ?? "Hover or select a county";
    age.textContent = row ? formatAge(row.medianAge) : "...";
    moe.textContent = row?.marginOfError === null || !row ? "..." : `±${row.marginOfError.toFixed(1)} years`;
    fips.textContent = row?.fips ?? "...";
  }

  private setStatus(message: string): void {
    const status = this.root.querySelector<HTMLElement>(".county-status");
    if (status) status.textContent = message;
  }

  private setSummary(key: string, value: string): void {
    const element = this.root.querySelector<HTMLElement>(`[data-summary="${key}"]`);
    if (element) element.textContent = value;
  }

  private setLegend(key: string, value: string): void {
    const element = this.root.querySelector<HTMLElement>(`[data-legend="${key}"]`);
    if (element) element.textContent = value;
  }
}
