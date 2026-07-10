/**
 * Road Health System — Express server entry point.
 *
 * This is the Phase 2 hello-world shell. Real API routes are added ONE AT A TIME
 * in Phase 3, mirroring the Next.js API routes from road-health-system/src/app/api.
 *
 * The foundation below already wires the audit's known risks so every future
 * endpoint inherits them:
 *   - R1 CORS: restricted to the Vite client origin (env-configured).
 *   - R7:      express.json with a 25mb limit (base64 image uploads for verify-photo).
 *   - R8:      express.urlencoded so Twilio's form-encoded IVR callbacks parse.
 */
import "dotenv/config";
import express from "express";
import cors from "cors";

import ivrRouter from "./routes/ivr.js";
import verifyPhotoRouter from "./routes/verifyPhoto.js";
import parseComplaintRouter from "./routes/parseComplaint.js";
import reportsRouter from "./routes/reports.js";
import reportsPdfRouter from "./routes/reportsPdf.js";

const app = express();

const PORT = process.env.PORT || 4000;
// R1 — the browser (Vite dev server) is a different origin than this API, so we
// must explicitly allow it. Configured via env so prod/tunnel origins are easy to set.
// The client is pinned to a fixed port (5180 via strictPort in vite.config.js), so
// this is a single deterministic origin. Comma-separated is still supported for
// adding production/tunnel origins later.
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://localhost:5180";
const ALLOWED_ORIGINS = CLIENT_ORIGIN.split(",").map((o) => o.trim());

app.use(cors({ origin: ALLOWED_ORIGINS }));

// R7 — report summaries and, especially, base64 photos in /api/verify-photo can be
// several MB; Express defaults to ~100kb which would 413. 25mb matches the audit plan.
app.use(express.json({ limit: "25mb" }));
// R8 — Twilio posts IVR callbacks as application/x-www-form-urlencoded, not JSON.
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

// ── Hello-world / boot proof ──────────────────────────────────────────────
app.get("/", (req, res) => {
  res.json({ message: "Road Health System API — Express server is running 🚀" });
});

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    service: "road-health-server",
    time: new Date().toISOString(),
  });
});

// ── API routes (migrated from Next.js, one at a time) ─────────────────────
// Mounted at /api/ivr so paths stay identical to the Next app (e.g. /api/ivr/status).
app.use("/api/ivr", ivrRouter);
app.use("/api/verify-photo", verifyPhotoRouter);
app.use("/api/parse-complaint", parseComplaintRouter);
app.use("/api/reports", reportsRouter);
app.use("/api/reports", reportsPdfRouter);

app.listen(PORT, () => {
  console.log(`✅ Server listening on http://localhost:${PORT}`);
  console.log(`   CORS allowed origins: ${ALLOWED_ORIGINS.join(", ")}`);
});
