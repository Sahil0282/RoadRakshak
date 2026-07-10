/**
 * Base URL of the Express API server.
 *
 * In the Next.js app, API calls were same-origin (`fetch("/api/...")`). The Express
 * server is now a separate origin, so every migrated `/api/...` call becomes
 * `${API_URL}/api/...`. Static assets (CSVs, GeoJSON) stay relative — Vite serves
 * those from client/public at "/".
 */
export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";
