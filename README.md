# ATELIER OSINT

A free, open-source intelligence (OSINT) research platform in the Atelier AI ecosystem. It has a global map of public data feeds, investigation workspaces, an evidence library, a relationship graph, a report generator and the **ATELIER INTELLIGENCE** assistant.

There are no paid subscriptions and no paid APIs. Core features need no keys at all.

---

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173 (includes the /api server routes)
```

To turn on the AI assistant locally, copy `.env.example` to `.env`, set `GROQ_API_KEY`, and restart `npm run dev`. The dev server passes `.env` values to the `/api` routes.

## Deploy to Vercel (recommended)

1. Push this folder to a GitHub repository.
2. In Vercel, choose **Add New → Project** and import the repo. The framework is detected as **Vite** and no build settings need changing.
3. Under **Settings → Environment Variables**, add:
   - `GROQ_API_KEY`: the same free Groq key Atelier uses. It enables the AI assistant and AI report sections.
   - `GEMINI_API_KEY` (optional): a free backup model.
   - `AISSTREAM_API_KEY` (optional): enables vessel snapshots. Get a free key at aisstream.io.
   - `OSINT_ACCESS_TOKEN` (recommended for public URLs): AI and proxy calls then require this token, which users enter in Settings.
4. Deploy.

The `api/` folder holds four Vercel Functions:

| Route | Purpose |
|---|---|
| `/api/health` | Reports which server features are configured |
| `/api/intel` | Atelier AI chat. Tries the Groq models in order (the same fallback approach as Atelier's `lib/llm.ts`), then Gemini |
| `/api/data` | An allow-listed proxy for public data APIs that don't send CORS headers, plus an SSRF-protected article reader |
| `/api/ais` | Opens AISStream for about 12 s and returns commercial (Class A) vessels in the requested box |

On a static host with no server, everything still works except AI (point Settings at your own OpenAI-compatible endpoint, e.g. local Ollama), AIS and the article reader.

## Modules

| Module | What it does | Main sources |
|---|---|---|
| Overview | KPI tiles, hazard map, headlines, quake/alert/news charts, unified event timeline | USGS, GDACS, NASA EONET, NWS, GDELT |
| Global Intelligence Map | Leaflet map with 20 toggleable layers, filters, legend, place search and a source card for every marker | All of the below |
| World News | 10 category presets plus custom GDELT queries; filters, coverage volume, publishers, geolocated mentions, AI compare | GDELT DOC 2.0 / GEO 2.0 |
| Aviation | Live airline traffic per region, an airport database (6,148 airports), route lookup and statistics | OpenSky or adsb.lol, OurAirports |
| Maritime | Ports, shipping lanes, sea marks, chokepoints, AIS snapshots | Natural Earth, Benden 2022, OpenSeaMap, AISStream |
| Weather | Radar, IMERG precipitation, satellite clouds, city conditions, point forecasts, NWS alerts, cyclones | RainViewer, NASA GIBS, Open-Meteo, NWS, GDACS |
| Infrastructure | Live OpenStreetMap queries for power plants, substations, ports, rail, bridges, dams, telecom; national indicators | Overpass API, World Bank |
| Country Profiles | Facts, government form, economy, industry, trade, energy, transport, memberships, news and hazards for every country | REST Countries, World Bank, Wikidata, Wikipedia |
| OSINT Research Tools | 9 built-in tools (EXIF, image compare, coordinates, RDAP, DNS, Wayback, PDF metadata, SHA-256, credibility checklist) and 50 linked external tools | — |
| Investigation Workspaces | Projects with objectives, notes, sources, evidence, findings and a timeline. Every item needs a source reference | Local (IndexedDB) |
| Relationship Graph | Cytoscape graph of sourced, dated, confidence-rated relationships; search, layouts, PNG/JSON export | Local |
| Evidence Library | Files with SHA-256 integrity checks, verification status, timeline view, bulk actions, MD/CSV/JSON export | Local |
| AI Assistant | Chat that answers from attached context packs, with every claim labelled VERIFIED / REPORTED / UNVERIFIED / AI ANALYSIS and cited as [S#] | Atelier AI |
| Report Generator | Six report formats with methodology, findings, sources, confidence and limitations; PDF, Markdown and JSON export | Local + Atelier AI |

## Honesty rules built into the code

- **No simulated data.** If a feed fails, its panel says "unavailable" and shows the error. Nothing is filled in.
- **Freshness is always labelled:** live, near real-time, delayed, periodic, static snapshot or on demand.
- **Every marker card** shows name, location, description, event and update times, the original source and URL, a reliability class and related links.
- **The AI only works when a model is actually connected.** Without one, the assistant explains what to configure.
- **External tools in the directory are marked "External link"** and are never presented as integrated.

## Privacy and responsible OSINT

- Research data lives in your browser's IndexedDB. It is never uploaded. Use Settings → Privacy to back up, restore or wipe it.
- Aircraft: only flights with airline callsigns are plotted. Private and general-aviation aircraft are counted but hidden, and there is no owner or registration lookup.
- Vessels: only Class A (commercial) AIS is collected. Sailing and pleasure craft are dropped on the server.
- There is no facial recognition, licence-plate reading, people search or personal-data enrichment.
- RDAP lookups show the registrar and dates only. Registrant contact data is ignored.
- The assistant's system prompt refuses to identify, locate or profile private individuals.

## Bundled datasets

`public/data/` contains preprocessed snapshots. Natural Earth countries, ports and cities, and OurAirports, are public domain. The shipping lanes are CC BY 4.0. Refresh them with:

```bash
npm run datasets
```

## Project layout

```
api/            Vercel Functions (thin wrappers)
server/         Shared server router (AI, data proxy, article reader, AIS)
src/lib/        Data adapters (sources/*), network layer with source-health registry, IndexedDB schema, AI context packs, exports
src/components/ Map, info card, UI kit, evidence dialog
src/pages/      One file per module
scripts/        Dataset preprocessing
```
