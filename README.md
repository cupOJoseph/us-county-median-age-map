# US County Median Age Map

Interactive US county map colored by median age, built with Leaflet, Mapbox tiles, and U.S. Census ACS data. Counties show median age on hover or selection, and the full data table appears below the map.

Deployed app:

https://cupojoseph.github.io/us-county-median-age-map/

## Data Sources

- Median age estimates: U.S. Census Bureau ACS 2020-2024 5-year detailed table B01002, variable `B01002_001E`: [acsdt5y2024-b01002.dat](https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/acsdt5y2024-b01002.dat)
- County names and ACS geography lookup: [Geos20245YR.txt](https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/documentation/Geos20245YR.txt)
- County boundary geometry: U.S. Census Bureau 2024 cartographic boundary file, county 5m shapefile: [cb_2024_us_county_5m.zip](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_county_5m.zip)
- Basemap tiles: [Mapbox](https://www.mapbox.com/)

The checked-in app data lives in `public/data/county-median-age-2024.json` and `public/data/us-counties-2024.geojson`.

## Development

```bash
npm install
npm run dev
```

## Build

```bash
npm run check
npm run build
```

For GitHub Pages project hosting:

```bash
VITE_BASE_PATH=/us-county-median-age-map/ npm run build
```

Set `VITE_MAPBOX_TOKEN` to use Mapbox tiles. Without it, the app falls back to OpenStreetMap tiles for local development.

## License

MIT
