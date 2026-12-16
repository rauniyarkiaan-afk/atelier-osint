// Vercel Function: delegates to the shared router so dev (Vite) and production behave the same.
import { route } from "../server/router.js";

export function GET(request: Request) {
  return route(request);
}
export function POST(request: Request) {
  return route(request);
}
