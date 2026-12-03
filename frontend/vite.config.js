import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const viteAllowedHosts = () => {
  const raw = process.env.VITE_ALLOWED_HOSTS;
  if (typeof raw !== "string") return null;
  const list = raw
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  return list.length ? list : null;
};

const allowedHosts = viteAllowedHosts();

export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 800,
    // dist/.vite/manifest.json: which SOURCE module each emitted chunk was built from. The bundle budget
    // (scripts/check-bundle-size.js) classifies lazy chunks by source module, never by output file name.
    manifest: true
  },
  server: {
    host: true,
    port: 5173,
    // When the dev server is reached via a hostname other than localhost (e.g. reverse proxy),
    // set VITE_ALLOWED_HOSTS (see docker-compose.yml / compose.override.yml). Unset or empty = Vite defaults.
    ...(allowedHosts ? { allowedHosts } : {}),
    fs: {
      // Allow Vite to serve files from frontend workspace and sibling shared/ directory.
      // In containerized builds, /app/frontend and /app/shared are siblings.
      allow: [
        __dirname,
        path.resolve(__dirname, "../shared")
      ]
    }
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.js"],
    include: ["src/**/*.{test,spec}.{js,jsx}", "tests/**/*.{test,spec}.{js,jsx}"]
  }
});
