// Country reference data: mledoze/countries (open dataset), World Bank indicators, Wikidata, Wikipedia.
import { fetchSource } from "../net";

export interface CountryBasic {
  name: { common: string; official: string };
  cca2: string;
  cca3: string;
  capital?: string[];
  region: string;
  subregion?: string;
  population: number;
  area: number;
  flags: { svg: string; png: string; alt?: string };
  latlng: number[];
}
type Mledoze = {
  name: { common: string; official: string };
  cca2: string;
  cca3: string;
  capital?: string[];
  region: string;
  subregion?: string;
  area?: number;
  latlng?: number[];
  languages?: Record<string, string>;
  currencies?: Record<string, { name: string; symbol?: string }>;
  borders?: string[];
  landlocked?: boolean;
  unMember?: boolean;
  independent?: boolean;
  tld?: string[];
  demonyms?: { eng?: { m: string } };
  idd?: { root?: string; suffixes?: string[] };
};
// REST Countries now requires an account key, so country basics come from the open mledoze/countries dataset
// (ODbL) and population from the World Bank.
const COUNTRIES_URL = "https://raw.githubusercontent.com/mledoze/countries/master/countries.json";
let rawP: Promise<{ rows: Mledoze[]; pop: Map<string, number>; fetchedAt: number }> | null = null;
function loadRaw() {
  rawP ??= Promise.all([
    fetchSource<Mledoze[]>("restcountries", COUNTRIES_URL, { ttl: 7 * 24 * 3600_000, timeout: 30_000 }),
    fetchSource<[unknown, { countryiso3code: string; value: number | null }[] | null]>("worldbank", "https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL?format=json&mrnev=1&per_page=400", { ttl: 24 * 3600_000 }).catch(() => null),
  ]).then(([c, p]) => ({
    rows: c.data,
    pop: new Map((p?.data?.[1] ?? []).filter((x) => x.value !== null).map((x) => [x.countryiso3code, x.value as number] as const)),
    fetchedAt: c.fetchedAt,
  }));
  rawP.catch(() => (rawP = null));
  return rawP;
}
function toFull(x: Mledoze, pop: Map<string, number>): CountryFull {
  const lc = x.cca2.toLowerCase();
  return {
    name: { common: x.name.common, official: x.name.official },
    cca2: x.cca2,
    cca3: x.cca3,
    capital: x.capital,
    region: x.region,
    subregion: x.subregion,
    population: pop.get(x.cca3) ?? 0,
    area: x.area ?? 0,
    flags: { svg: `https://flagcdn.com/${lc}.svg`, png: `https://flagcdn.com/w320/${lc}.png`, alt: `Flag of ${x.name.common}` },
    latlng: x.latlng ?? [0, 0],
    languages: x.languages,
    currencies: x.currencies,
    borders: x.borders,
    timezones: [],
    landlocked: !!x.landlocked,
    unMember: !!x.unMember,
    independent: x.independent,
    continents: [x.region],
    tld: x.tld,
    demonyms: x.demonyms,
    idd: x.idd,
    maps: { openStreetMaps: `https://www.openstreetmap.org/search?query=${encodeURIComponent(x.name.common)}`, googleMaps: `https://www.google.com/maps/place/${encodeURIComponent(x.name.common)}` },
  };
}
let listP: Promise<{ countries: CountryBasic[]; fetchedAt: number }> | null = null;
export function listCountries() {
  listP ??= loadRaw().then((r) => ({
    countries: r.rows.map((x) => toFull(x, r.pop)).sort((a, b) => a.name.common.localeCompare(b.name.common)),
    fetchedAt: r.fetchedAt,
  }));
  listP.catch(() => (listP = null));
  return listP;
}

export interface CountryFull extends CountryBasic {
  languages?: Record<string, string>;
  currencies?: Record<string, { name: string; symbol?: string }>;
  borders?: string[];
  timezones: string[];
  landlocked: boolean;
  unMember: boolean;
  independent?: boolean;
  continents: string[];
  car?: { side: string };
  maps?: { openStreetMaps: string; googleMaps: string };
  tld?: string[];
  gini?: Record<string, number>;
  demonyms?: { eng?: { m: string } };
  idd?: { root?: string; suffixes?: string[] };
}
export async function getCountry(cca3: string) {
  const r = await loadRaw();
  const x = r.rows.find((c) => c.cca3 === cca3.toUpperCase());
  if (!x) throw new Error(`Unknown country code ${cca3}`);
  return { country: toFull(x, r.pop), fetchedAt: r.fetchedAt };
}

export const WB_INDICATORS = {
  gdp: { code: "NY.GDP.MKTP.CD", label: "GDP (current US$)", unit: "usd" },
  gdpPc: { code: "NY.GDP.PCAP.CD", label: "GDP per capita (current US$)", unit: "usd" },
  growth: { code: "NY.GDP.MKTP.KD.ZG", label: "GDP growth (annual %)", unit: "%" },
  inflation: { code: "FP.CPI.TOTL.ZG", label: "Inflation, consumer prices (annual %)", unit: "%" },
  trade: { code: "NE.TRD.GNFS.ZS", label: "Trade (% of GDP)", unit: "%" },
  exports: { code: "NE.EXP.GNFS.CD", label: "Exports of goods and services (US$)", unit: "usd" },
  imports: { code: "NE.IMP.GNFS.CD", label: "Imports of goods and services (US$)", unit: "usd" },
  agri: { code: "NV.AGR.TOTL.ZS", label: "Agriculture, value added (% of GDP)", unit: "%" },
  industry: { code: "NV.IND.TOTL.ZS", label: "Industry, value added (% of GDP)", unit: "%" },
  manuf: { code: "NV.IND.MANF.ZS", label: "Manufacturing, value added (% of GDP)", unit: "%" },
  services: { code: "NV.SRV.TOTL.ZS", label: "Services, value added (% of GDP)", unit: "%" },
  elecAccess: { code: "EG.ELC.ACCS.ZS", label: "Access to electricity (% of population)", unit: "%" },
  renew: { code: "EG.FEC.RNEW.ZS", label: "Renewable energy consumption (% of final energy)", unit: "%" },
  fossilElec: { code: "EG.ELC.FOSL.ZS", label: "Electricity from oil, gas and coal (% of total)", unit: "%" },
  energyImports: { code: "EG.IMP.CONS.ZS", label: "Energy imports, net (% of energy use)", unit: "%" },
  airPax: { code: "IS.AIR.PSGR", label: "Air transport, passengers carried", unit: "n" },
  airDep: { code: "IS.AIR.DPRT", label: "Air transport, registered carrier departures", unit: "n" },
  rail: { code: "IS.RRS.TOTL.KM", label: "Rail lines (total route-km)", unit: "km" },
  port: { code: "IS.SHP.GOOD.TU", label: "Container port traffic (TEU)", unit: "n" },
  urban: { code: "SP.URB.TOTL.IN.ZS", label: "Urban population (% of total)", unit: "%" },
  internet: { code: "IT.NET.USER.ZS", label: "Internet users (% of population)", unit: "%" },
  pop: { code: "SP.POP.TOTL", label: "Population, total", unit: "n" },
} as const;
export type IndicatorKey = keyof typeof WB_INDICATORS;

export interface Series { key: IndicatorKey; points: { year: number; value: number }[]; latest: { year: number; value: number } | null }
export async function worldBank(iso3: string, keys: IndicatorKey[]) {
  const results = await Promise.allSettled(
    keys.map(async (key) => {
      const url = `https://api.worldbank.org/v2/country/${iso3}/indicator/${WB_INDICATORS[key].code}?format=json&per_page=40&mrv=30`;
      const r = await fetchSource<[unknown, { date: string; value: number | null }[] | null]>("worldbank", url, { ttl: 24 * 3600_000 });
      const rows = (r.data?.[1] ?? []).filter((d) => d.value !== null).map((d) => ({ year: +d.date, value: d.value as number })).sort((a, b) => a.year - b.year);
      return { key, points: rows, latest: rows[rows.length - 1] ?? null } as Series;
    }),
  );
  const out: Partial<Record<IndicatorKey, Series>> = {};
  results.forEach((r, i) => {
    out[keys[i]] = r.status === "fulfilled" ? r.value : { key: keys[i], points: [], latest: null };
  });
  return out;
}

export async function wikidataCountry(iso3: string) {
  const sparql = `SELECT ?item ?govLabel ?orgLabel WHERE {
  ?item wdt:P298 "${iso3.replace(/[^A-Z]/g, "")}" .
  OPTIONAL { ?item wdt:P122 ?gov . }
  OPTIONAL { ?item p:P463 ?m . ?m ps:P463 ?org . FILTER NOT EXISTS { ?m pq:P582 ?end . } }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}`;
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
  const r = await fetchSource<{ results: { bindings: { item: { value: string }; govLabel?: { value: string }; orgLabel?: { value: string } }[] } }>("wikidata", url, { ttl: 24 * 3600_000, init: { headers: { accept: "application/sparql-results+json" } } });
  const b = r.data.results.bindings;
  const gov = [...new Set(b.map((x) => x.govLabel?.value).filter((v): v is string => !!v && !/^Q\d+$/.test(v)))];
  const orgs = [...new Set(b.map((x) => x.orgLabel?.value).filter((v): v is string => !!v && !/^Q\d+$/.test(v)))].sort();
  return { item: b[0]?.item.value, government: gov, memberships: orgs, fetchedAt: r.fetchedAt };
}

export async function wikiSummary(title: string) {
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`;
  const r = await fetchSource<{ extract: string; content_urls?: { desktop?: { page: string } }; timestamp?: string }>("wikipedia", url, { ttl: 24 * 3600_000 });
  return { extract: r.data.extract, url: r.data.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`, edited: r.data.timestamp, fetchedAt: r.fetchedAt };
}
