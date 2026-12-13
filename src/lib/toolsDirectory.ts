// Directory of free, legitimate OSINT research tools. External tools are links only — never presented as integrated.
export type Availability = "Free" | "Free tier" | "Freemium" | "Free (account)" | "Free (non-commercial)";
export interface Tool {
  name: string;
  url: string;
  category: "image" | "geo" | "web" | "news" | "docs" | "verify";
  description: string;
  availability: Availability;
  use: string;
  builtin?: string; // id of an ATELIER OSINT built-in equivalent
}
export const CATEGORIES: Record<Tool["category"], string> = {
  image: "Image verification",
  geo: "Geographic research",
  web: "Website research",
  news: "News research",
  docs: "Document research",
  verify: "Verification",
};

export const TOOLS: Tool[] = [
  // A. Image verification
  { category: "image", name: "TinEye", url: "https://tineye.com", availability: "Free (non-commercial)", description: "Reverse image search that finds where an image appears online and the oldest known copies.", use: "Upload or paste an image URL; sort results by oldest to find the earliest publication and check whether a 'new' photo is recycled." },
  { category: "image", name: "Google Lens", url: "https://lens.google.com", availability: "Free", description: "Visual search that matches images, landmarks, objects and text.", use: "Search a frame or crop of an image to identify locations and find other copies; crop to distinctive features." },
  { category: "image", name: "Bing Visual Search", url: "https://www.bing.com/visualsearch", availability: "Free", description: "Microsoft's reverse image search; often finds different matches than Google.", use: "Run the same image through several engines and compare results." },
  { category: "image", name: "Yandex Images", url: "https://yandex.com/images/", availability: "Free", description: "Reverse image search with strong matching for buildings and landscapes.", use: "Use the camera icon to upload an image; useful for scenes and architecture. Do not use it to identify private people." },
  { category: "image", name: "InVID-WeVerify plugin", url: "https://www.invid-project.eu/tools-and-services/invid-verification-plugin/", availability: "Free", description: "Browser extension for video and image verification: keyframes, metadata, forensic filters and reverse searches.", use: "Extract keyframes from a video and reverse-search them to find the original upload." },
  { category: "image", name: "FotoForensics", url: "https://fotoforensics.com", availability: "Free", description: "Error-level analysis and metadata for spotting edits in JPEG images.", use: "Treat ELA results as indicators, not proof; uploads are public, so don't upload sensitive material." },
  { category: "image", name: "Forensically", url: "https://29a.ch/photo-forensics/", availability: "Free", description: "In-browser forensic filters: clone detection, noise analysis, magnifier, metadata.", use: "Look for cloned regions and inconsistent noise; images are processed in your browser." },
  { category: "image", name: "Jeffrey's Image Metadata Viewer", url: "https://exif.regex.info/exif.cgi", availability: "Free", description: "Detailed EXIF, IPTC and XMP metadata reader.", use: "Check camera, timestamps and editing software; remember metadata is easily altered.", builtin: "exif" },

  // B. Geographic research
  { category: "geo", name: "OpenStreetMap", url: "https://www.openstreetmap.org", availability: "Free", description: "Community-built world map with detailed roads, buildings and infrastructure.", use: "Match features in images to mapped streets and buildings; check edit history for recent changes." },
  { category: "geo", name: "Overpass Turbo", url: "https://overpass-turbo.eu", availability: "Free", description: "Query OpenStreetMap data (e.g., all bridges or power plants in an area).", use: "Find candidate locations matching combinations of features seen in imagery.", builtin: "infrastructure" },
  { category: "geo", name: "Google Earth (web)", url: "https://earth.google.com/web/", availability: "Free", description: "3D globe with satellite imagery and, on desktop Pro, historical imagery.", use: "Compare terrain and building shapes from different angles to confirm a location." },
  { category: "geo", name: "Copernicus Browser", url: "https://browser.dataspace.copernicus.eu", availability: "Free (account)", description: "Sentinel satellite imagery (10 m), updated every few days, with time-lapse.", use: "Compare before/after imagery of floods, fires or construction; mind cloud cover and resolution limits." },
  { category: "geo", name: "NASA Worldview", url: "https://worldview.earthdata.nasa.gov", availability: "Free", description: "Daily global satellite imagery and environmental layers (fires, aerosols, snow).", use: "Confirm the timing and extent of large events such as smoke plumes and storms.", builtin: "map" },
  { category: "geo", name: "SunCalc", url: "https://www.suncalc.org", availability: "Free", description: "Sun position and shadow direction for any place and time.", use: "Estimate the time of day a photo was taken from shadow length and direction." },
  { category: "geo", name: "PeakVisor", url: "https://peakvisor.com", availability: "Freemium", description: "Identifies mountain ridgelines and peaks from a viewpoint.", use: "Match a skyline in an image to terrain to narrow down a location." },
  { category: "geo", name: "Natural Earth", url: "https://www.naturalearthdata.com", availability: "Free", description: "Public-domain boundaries, ports, airports and physical features.", use: "Reference boundaries for maps and analysis (bundled in this app).", builtin: "map" },
  { category: "geo", name: "Mapillary", url: "https://www.mapillary.com", availability: "Free", description: "Crowdsourced street-level imagery worldwide.", use: "Check what a street looked like where commercial street view is unavailable." },

  // C. Website research
  { category: "web", name: "ICANN Lookup", url: "https://lookup.icann.org", availability: "Free", description: "Official registration data (RDAP) for domain names.", use: "Check registration and expiry dates and registrar; personal contact data is normally redacted.", builtin: "rdap" },
  { category: "web", name: "Wayback Machine", url: "https://web.archive.org", availability: "Free", description: "Billions of archived web pages going back to 1996.", use: "See how a page looked on a given date and preserve pages before they change.", builtin: "wayback" },
  { category: "web", name: "archive.today", url: "https://archive.ph", availability: "Free", description: "On-demand page snapshots, often capturing pages Wayback misses.", use: "Capture a page as evidence and cite the snapshot URL." },
  { category: "web", name: "crt.sh", url: "https://crt.sh", availability: "Free", description: "Certificate Transparency search: certificates issued for a domain.", use: "Discover subdomains an organisation has publicly certified and when." },
  { category: "web", name: "urlscan.io", url: "https://urlscan.io", availability: "Free tier", description: "Scans a website and records requests, technologies, screenshots and links.", use: "Check what a suspicious page loads without visiting it yourself; use private scans for sensitive URLs." },
  { category: "web", name: "BuiltWith", url: "https://builtwith.com", availability: "Freemium", description: "Website technology profiling (CMS, analytics, hosting).", use: "Identify shared analytics or ad IDs between sites run by the same organisation." },
  { category: "web", name: "Wappalyzer", url: "https://www.wappalyzer.com", availability: "Freemium", description: "Browser extension that shows the technologies a site uses.", use: "Quickly profile a site's stack while browsing." },
  { category: "web", name: "DNSDumpster", url: "https://dnsdumpster.com", availability: "Free tier", description: "Passive DNS reconnaissance and host mapping for a domain.", use: "Map an organisation's public DNS footprint. Only research infrastructure you have a legitimate reason to study.", builtin: "dns" },
  { category: "web", name: "VirusTotal", url: "https://www.virustotal.com", availability: "Free", description: "Reputation and malware scanning for URLs, domains and files.", use: "Check whether a link is known-malicious before opening it; submissions are shared with security vendors." },

  // D. News research
  { category: "news", name: "GDELT Project", url: "https://www.gdeltproject.org", availability: "Free", description: "Global monitoring of broadcast, print and web news in 100+ languages.", use: "Track coverage volume and find reporting across countries (integrated in World News).", builtin: "news" },
  { category: "news", name: "Google News", url: "https://news.google.com", availability: "Free", description: "Aggregated current news with full-coverage clustering.", use: "Use 'Full coverage' to see how different outlets report the same story." },
  { category: "news", name: "ReliefWeb", url: "https://reliefweb.int", availability: "Free", description: "UN OCHA's humanitarian information service: situation reports, maps and assessments.", use: "Find authoritative reports on disasters and humanitarian crises." },
  { category: "news", name: "UN Press", url: "https://press.un.org", availability: "Free", description: "Official United Nations meeting coverage and press releases.", use: "Quote what was actually said in UN bodies rather than secondary summaries." },
  { category: "news", name: "European Commission Press Corner", url: "https://ec.europa.eu/commission/presscorner", availability: "Free", description: "Official EU press releases, statements and fact sheets.", use: "Verify EU policy announcements against the primary release." },
  { category: "news", name: "Federal Register", url: "https://www.federalregister.gov", availability: "Free", description: "Official daily publication of US federal rules, notices and executive orders.", use: "Check the primary text and effective dates of US regulations." },
  { category: "news", name: "Chronicling America (Library of Congress)", url: "https://www.loc.gov/collections/chronicling-america/", availability: "Free", description: "Digitised historic American newspapers.", use: "Research historical events and the history of places and institutions." },
  { category: "news", name: "Internet Archive TV News", url: "https://archive.org/details/tv", availability: "Free", description: "Searchable captions of TV news broadcasts.", use: "Find when and how a story was reported on television." },

  // E. Document research
  { category: "docs", name: "Internet Archive", url: "https://archive.org", availability: "Free", description: "Books, documents, media and datasets.", use: "Find older reports and publications no longer online elsewhere." },
  { category: "docs", name: "DocumentCloud", url: "https://www.documentcloud.org", availability: "Free", description: "Primary-source documents published by newsrooms, with annotations.", use: "Read the documents behind investigative stories." },
  { category: "docs", name: "SEC EDGAR full-text search", url: "https://www.sec.gov/edgar/search/", availability: "Free", description: "US public company filings (annual reports, ownership, material events).", use: "Research companies' operations, subsidiaries and disclosed risks from primary filings." },
  { category: "docs", name: "GovInfo", url: "https://www.govinfo.gov", availability: "Free", description: "Official US government publications: laws, hearings, reports.", use: "Cite authenticated primary documents." },
  { category: "docs", name: "EUR-Lex", url: "https://eur-lex.europa.eu", availability: "Free", description: "EU law, treaties, case law and official journal.", use: "Check the consolidated text of EU legislation." },
  { category: "docs", name: "UN Digital Library", url: "https://digitallibrary.un.org", availability: "Free", description: "UN resolutions, reports, voting records and maps.", use: "Find resolution texts and how member states voted." },
  { category: "docs", name: "World Bank Documents & Reports", url: "https://documents.worldbank.org", availability: "Free", description: "Project documents, country studies and evaluations.", use: "Background on infrastructure projects and national economies." },
  { category: "docs", name: "OpenCorporates", url: "https://opencorporates.com", availability: "Free tier", description: "Open database of company registrations from official registries worldwide.", use: "Confirm a company's registration, status and officers as listed in official registries." },

  // F. Verification
  { category: "verify", name: "Google Fact Check Explorer", url: "https://toolbox.google.com/factcheck/explorer", availability: "Free", description: "Search fact-checks published by organisations worldwide.", use: "Check whether a claim or image has already been fact-checked." },
  { category: "verify", name: "IFCN signatories", url: "https://ifcncodeofprinciples.poynter.org", availability: "Free", description: "Fact-checking organisations verified against the IFCN Code of Principles.", use: "Assess whether a fact-checker follows recognised standards." },
  { category: "verify", name: "AFP Fact Check", url: "https://factcheck.afp.com", availability: "Free", description: "Multilingual fact-checks from Agence France-Presse.", use: "Find debunks of viral images and claims in many languages." },
  { category: "verify", name: "Full Fact", url: "https://fullfact.org", availability: "Free", description: "UK independent fact-checking charity.", use: "Check claims in UK public debate." },
  { category: "verify", name: "PolitiFact", url: "https://www.politifact.com", availability: "Free", description: "US fact-checking of political claims.", use: "Check claims by US public officials." },
  { category: "verify", name: "Snopes", url: "https://www.snopes.com", availability: "Free", description: "Long-running fact-checking of rumours and viral content.", use: "Look up viral stories and images." },
  { category: "verify", name: "EUvsDisinfo", url: "https://euvsdisinfo.eu", availability: "Free", description: "EU East StratCom database of documented disinformation cases.", use: "Check whether a narrative matches previously documented disinformation." },
  { category: "verify", name: "Bellingcat Online Investigation Toolkit", url: "https://bellingcat.gitbook.io/toolkit", availability: "Free", description: "Curated guide to investigation tools with instructions.", use: "Find tools and methods for specific verification tasks." },
];
