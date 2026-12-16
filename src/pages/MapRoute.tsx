import { lazy } from "react";

const CommandMap = lazy(() => import("./CommandMap"));
const ClassicMap = lazy(() => import("./MapPage"));

/** #/map is the command-centre view; #/map?classic=1 keeps the full layer-panel map. */
export default function MapRoute({ params }: { params: URLSearchParams }) {
  return params.get("classic") === "1" ? <ClassicMap params={params} /> : <CommandMap params={params} />;
}
