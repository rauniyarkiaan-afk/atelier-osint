// Pure-JS SGP4 parts of satellite.js, imported directly so the bundle skips its optional WebAssembly build.
export { json2satrec } from "../../node_modules/satellite.js/dist/io.js";
export { propagate, gstime } from "../../node_modules/satellite.js/dist/propagation.js";
export { eciToGeodetic, degreesLat, degreesLong } from "../../node_modules/satellite.js/dist/transforms.js";
export type { SatRec, OMMJsonObject } from "satellite.js";
