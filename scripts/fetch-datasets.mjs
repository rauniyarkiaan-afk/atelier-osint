// Downloads free, openly licensed reference datasets and writes compact copies into public/data.
// Run with: npm run datasets   (the repository already ships the output; re-run to refresh)
import { writeFileSync, mkdirSync } from "node:fs";

const OUT = new URL("../public/data/", import.meta.url);
mkdirSync(OUT, { recursive: true });
const NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/";
const retrieved = new Date().toISOString().slice(0, 10);
const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
const roundCoords = (c, d) => (typeof c[0] === "number" ? [round(c[0], d), round(c[1], d)] : c.map((x) => roundCoords(x, d)));

async function get(url, kind = "json") {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return kind === "json" ? r.json() : r.text();
}
const manifest = [];
function save(name, data, meta) {
  const body = JSON.stringify(data);
  writeFileSync(new URL(name, OUT), body);
  manifest.push({ file: name, bytes: body.length, retrieved, ...meta });
  console.log(name, (body.length / 1024).toFixed(0) + " KB");
}

// 1. Country boundaries (Natural Earth 1:110m, public domain)
{
  const src = NE + "ne_110m_admin_0_countries.geojson";
  const g = await get(src);
  const features = g.features.map((f) => {
    const p = f.properties;
    const iso3 = p.ISO_A3 !== "-99" ? p.ISO_A3 : p.ADM0_A3;
    return {
      type: "Feature",
      properties: { name: p.NAME, iso3, iso2: p.ISO_A2 !== "-99" ? p.ISO_A2 : p.ISO_A2_EH, continent: p.CONTINENT, labelX: p.LABEL_X, labelY: p.LABEL_Y },
      geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates, 3) },
    };
  });
  save("countries-110m.json", { type: "FeatureCollection", features }, { title: "Country boundaries 1:110m", source: "Natural Earth", sourceUrl: src, license: "Public domain" });
}

// 2. Ports (Natural Earth 1:10m ports, public domain)
{
  const src = NE + "ne_10m_ports.geojson";
  const g = await get(src);
  const ports = g.features.map((f) => ({ name: f.properties.name, lon: round(f.geometry.coordinates[0]), lat: round(f.geometry.coordinates[1]), rank: f.properties.scalerank, website: f.properties.website || null }));
  save("ports.json", ports, { title: "World ports", source: "Natural Earth 1:10m Ports", sourceUrl: src, license: "Public domain" });
}

// 3. Shipping lanes (Benden 2022, derived from CIA Map of the World's Oceans; CC BY 4.0)
{
  const src = "https://raw.githubusercontent.com/newzealandpaul/Shipping-Lanes/main/data/Shipping_Lanes_v1.geojson";
  const g = await get(src);
  const features = g.features.map((f) => ({ type: "Feature", properties: { type: f.properties.Type }, geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates, 2) } }));
  save("shipping-lanes.json", { type: "FeatureCollection", features }, { title: "Global shipping lanes", source: "Benden, P. (2022). Global Shipping Lanes. Zenodo. doi:10.5281/zenodo.6361763", sourceUrl: "https://github.com/newzealandpaul/Shipping-Lanes", license: "CC BY 4.0 (excluding Statista)" });
}

// 4. Airports (OurAirports, public domain): large + medium airports, plus small ones with scheduled service
{
  const src = "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv";
  const csv = await get(src, "text");
  const rows = parseCSV(csv);
  const head = rows.shift();
  const ix = Object.fromEntries(head.map((h, i) => [h, i]));
  const keep = rows.filter((r) => r[ix.type] === "large_airport" || r[ix.type] === "medium_airport" || (r[ix.type] === "small_airport" && r[ix.scheduled_service] === "yes"));
  // compact columns
  const cols = ["ident", "type", "name", "lat", "lon", "elev", "country", "region", "city", "sched", "icao", "iata", "home", "wiki"];
  const data = keep.map((r) => [r[ix.ident], r[ix.type].replace("_airport", ""), r[ix.name], round(+r[ix.latitude_deg]), round(+r[ix.longitude_deg]), r[ix.elevation_ft] ? +r[ix.elevation_ft] : null, r[ix.iso_country], r[ix.iso_region], r[ix.municipality], r[ix.scheduled_service] === "yes" ? 1 : 0, r[ix.icao_code] || r[ix.gps_code] || "", r[ix.iata_code] || "", r[ix.home_link] || "", r[ix.wikipedia_link] || ""]);
  save("airports.json", { cols, data }, { title: "Airports (large, medium, and scheduled-service small)", source: "OurAirports", sourceUrl: "https://ourairports.com/data/", license: "Public domain" });
}

// 5. Major cities for weather sampling (Natural Earth populated places, public domain)
{
  const src = NE + "ne_50m_populated_places_simple.geojson";
  const g = await get(src);
  const cities = g.features
    .map((f) => ({ name: f.properties.name, country: f.properties.adm0name, iso3: f.properties.adm0_a3, pop: f.properties.pop_max, lat: round(f.properties.latitude, 3), lon: round(f.properties.longitude, 3), capital: f.properties.adm0cap === 1 || f.properties.featurecla === "Admin-0 capital" }))
    .sort((a, b) => b.pop - a.pop);
  // Top 160 by population plus every national capital, de-duplicated
  const picked = new Map();
  for (const c of cities.slice(0, 160)) picked.set(c.name + c.iso3, c);
  for (const c of cities.filter((c) => c.capital)) picked.set(c.name + c.iso3, c);
  save("cities.json", [...picked.values()], { title: "Major cities and national capitals", source: "Natural Earth 1:50m Populated Places", sourceUrl: src, license: "Public domain" });
}

writeFileSync(new URL("manifest.json", OUT), JSON.stringify(manifest, null, 2));
console.log("done");

function parseCSV(text) {
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}
