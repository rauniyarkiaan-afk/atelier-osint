import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { route } from "./server/router";

/** Serves the same /api/* handlers that Vercel runs in production, so `npm run dev` works end to end. */
function apiInDev(): Plugin {
  return {
    name: "atelier-api-dev",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/")) return next();
        try {
          const url = new URL(req.url, "http://localhost");
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const body = chunks.length ? Buffer.concat(chunks) : undefined;
          const request = new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body: req.method === "GET" || req.method === "HEAD" ? undefined : body });
          const response = await route(request);
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String((err as Error).message) }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Make .env values (GROQ_API_KEY, etc.) visible to the /api routes during `npm run dev`.
  for (const [k, v] of Object.entries(loadEnv(mode, process.cwd(), ""))) process.env[k] ??= v;
  return {
    plugins: [react(), tailwindcss(), apiInDev()],
    worker: { format: "es" as const },
    build: { chunkSizeWarningLimit: 1500 },
  };
});
