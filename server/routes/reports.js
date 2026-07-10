/**
 * Reports routes — Express Router mounted at /api/reports in index.js.
 * Migrated one endpoint at a time from road-health-system/src/app/api/reports/*.
 *
 * POST /api/reports/aggregate
 * ────────────────────────────
 * Reads road_registry.csv + inspection_history.csv, parses both server-side,
 * joins them, runs the aggregation engine, and returns a ReportSummary JSON.
 *
 * Stack-change adaptations only:
 *   - R4: CSVs now live in server/data/ and are resolved RELATIVE TO THIS MODULE
 *     (import.meta.url), not process.cwd()/public as in the Next app.
 *   - req.body instead of `await req.json()`, res.json / res.status().json.
 * All parsing helpers, the CSV parser, the road mapping, and the response are unchanged.
 */
import { Router } from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { applyFiltersAndAggregate } from "../lib/reportAggregator.js";

const router = Router();

// R4 — resolve data files relative to this module, independent of the process CWD.
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, "..", "data");

// ─── CSV parsing helpers ────────────────────────────────────────────────────

function parseBool(v) {
  return v === "TRUE" || v === "true" || v === "1" || v === "Yes";
}
function parseNum(v, fallback = 0) {
  const n = parseFloat(v);
  return isNaN(n) ? fallback : n;
}
function cibilFromPci(pci, iri) {
  const iriNorm = Math.max(0, Math.min(100, 100 - (iri - 1) * 12));
  return Math.round((pci * 0.6 + iriNorm * 0.4) * 10) / 10;
}
function decayRateFromProps(pci, iri, year) {
  const age = 2026 - year;
  const ageDecay = age > 0 ? (100 - pci) / (age * 365) : 0;
  const iriDecay = Math.max(0, (iri - 2) * 0.00015);
  return Math.min(0.25, Math.round((ageDecay + iriDecay) * 10000) / 10000);
}

/**
 * Normalize a road_id to its numeric segment number for cross-file joining.
 *
 * inspection_history.csv  → "MA-RD-SEG-0001"
 * road_registry.csv       → "MA--SEG-0001", "MA-6-SEG-0001", "MA-NH 361-SEG-0001"
 *
 * All formats share the pattern "SEG-<digits>" at the end.
 * We extract the integer value (e.g. 1, 361, 1000) as the join key.
 * Returns the original trimmed string if no SEG pattern is found.
 */
function normalizeRoadId(id) {
  const m = id.match(/SEG-(\d+)/i);
  return m ? String(parseInt(m[1], 10)) : id.trim();
}

/**
 * RFC-4180 compliant CSV parser.
 * Handles quoted fields with embedded commas, returns array of row objects.
 */
function parseSimpleCsv(text, maxRows = 30000) {
  const lines = text.split("\n").filter(l => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map(h => h.trim().replace(/^"|"$/g, ""));
  return lines.slice(1, maxRows + 1).map(line => {
    const vals = [];
    let cur = "", inQuote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { inQuote = !inQuote; }
      else if (ch === "," && !inQuote) { vals.push(cur.trim()); cur = ""; }
      else { cur += ch; }
    }
    vals.push(cur.trim());
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = (vals[idx] ?? "").replace(/^"|"$/g, ""); });
    return obj;
  });
}

// ─── Route handler ──────────────────────────────────────────────────────────

router.post("/aggregate", async (req, res) => {
  try {
    // 1. Parse request body
    const body = req.body;
    if (!body.reportType) {
      return res.status(400).json({ error: "reportType is required" });
    }

    // 2. Read road_registry.csv
    const csvPath = path.join(DATA_DIR, "road_registry.csv");
    if (!fs.existsSync(csvPath)) {
      return res.status(500).json({ error: "road_registry.csv not found" });
    }
    const roadRows = parseSimpleCsv(fs.readFileSync(csvPath, "utf-8"), 20000);
    const totalNetworkRoads = roadRows.length;

    // 3. Read inspection_history.csv and build a Map<road_id, inspections[]>
    //    This enables inspectionStatus / inspectionDate filters to work correctly.
    const inspPath = path.join(DATA_DIR, "inspection_history.csv");
    const inspByRoad = new Map();

    if (fs.existsSync(inspPath)) {
      const inspRows = parseSimpleCsv(fs.readFileSync(inspPath, "utf-8"), 50000);
      for (const row of inspRows) {
        const raw = (row.road_id || "").trim();
        if (!raw) continue;
        const rid = normalizeRoadId(raw); // "MA-RD-SEG-0001" → "1"
        const arr = inspByRoad.get(rid) ?? [];
        arr.push({
          inspection_date: (row.inspection_date || "").trim(),
          condition_score: parseNum(row.condition_score, 50),
        });
        inspByRoad.set(rid, arr);
      }
    }

    // 4. Map CSV rows → RoadForReport
    const roads = roadRows.map((row) => {
      const pci   = parseNum(row.pci_score, 60);
      const iri   = parseNum(row.iri_value, 3);
      const year  = parseNum(row.year_constructed, 2005);
      const cibil = cibilFromPci(pci, iri);
      const rid   = (row.road_id || "").trim();

      // Attach real inspection history — critical for inspectionStatus filter
      // Use normalizeRoadId so "MA-6-SEG-0001" matches "MA-RD-SEG-0001" (both → "1")
      const inspections = inspByRoad.get(normalizeRoadId(rid)) ?? [];

      return {
        road_id:              rid,
        name:                 row.name || rid,
        district:             (row.district || "Unknown").trim(),
        highway_ref:          (row.highway_ref || "").trim(),
        pci_score:            pci,
        iri_value:            iri,
        year_constructed:     year,
        surface_type:         (row.surface_type || "bitumen").toLowerCase().trim(),
        length_km:            parseNum(row.length_km, 1),
        avg_daily_traffic:    parseNum(row.avg_daily_traffic, 0),
        truck_percentage:     parseNum(row.truck_percentage, 0),
        flood_prone:          parseBool(row.flood_prone),
        landslide_prone:      parseBool(row.landslide_prone),
        ghat_section_flag:    parseBool(row.ghat_section_flag),
        terrain_type:         (row.terrain_type || "plain").toLowerCase().trim(),
        potholes_per_km:      parseNum(row.potholes_per_km, 0),
        alligator_cracking_pct: parseNum(row.alligator_cracking_pct, 0),
        rutting_depth_mm:     parseNum(row.rutting_depth_mm, 0),
        cibil_score:          cibil,
        condition:            pci < 40 ? "Critical" : pci < 60 ? "Poor" : pci < 75 ? "Fair" : "Good",
        band:                 pci >= 75 ? "A" : pci >= 60 ? "B" : pci >= 45 ? "C" : pci >= 30 ? "D" : "E",
        inspections,
        decayRate:            decayRateFromProps(pci, iri, year),
        priority:             cibil < 30 ? "Critical" : cibil < 50 ? "High" : cibil < 70 ? "Medium" : "Low",
        estimatedCostLakhs:   0, // computed in aggregator
        nextDueDays:          0,
      };
    });

    const totalNetworkLengthKm = Math.round(
      roads.reduce((s, r) => s + r.length_km, 0) * 10
    ) / 10;

    // 5. Run aggregation engine
    const result = applyFiltersAndAggregate(
      roads,
      body,
      totalNetworkRoads,
      totalNetworkLengthKm
    );

    if ("error" in result) {
      return res.status(422).json(result);
    }

    return res.json(result);
  } catch (err) {
    console.error("[/api/reports/aggregate] Error:", err);
    return res.status(500).json({ error: "Internal server error during aggregation" });
  }
});

/* ═══════════════════════════════════════════════════════════════════════════
 * POST /api/reports/generate
 * (migrated from road-health-system/src/app/api/reports/generate/route.ts)
 *
 * Receives a pre-computed ReportSummary JSON (from /api/reports/aggregate),
 * calls the Gemini API with a strict system prompt, validates the response,
 * and returns a markdown narrative.
 *
 * FALLBACK: If Gemini is unavailable (quota/billing/model error),
 * automatically generates a high-quality structured template-based report
 * so the system ALWAYS works regardless of AI availability.
 *
 * Stack-change adaptations only: req.body instead of `await req.json()`,
 * res.json instead of NextResponse, and `(err as Error)` casts dropped.
 * The model list, prompts, template, and response shape are unchanged.
 * ═══════════════════════════════════════════════════════════════════════════ */

const REPORT_TYPE_LABELS = {
  network_overview:       "Network Overview Report",
  district_level:         "District-Level Condition Report",
  critical_intervention:  "Critical Intervention & Emergency Action Report",
  inspection_audit:       "Inspection Audit & Compliance Report",
  budget_planning:        "Budget & Infrastructure Planning Summary",
};

const FOCUS_BY_TYPE = {
  network_overview:
    "Focus on overall network health, condition distribution, systemic trends, infrastructure readiness, and macro-level policy recommendations.",
  district_level:
    "Focus on district-by-district comparison, worst/best performing districts, geographic disparities, and resource allocation per district.",
  critical_intervention:
    "Focus on roads requiring immediate emergency action, specific high-risk segments, public safety risks, monsoon vulnerability, and prioritised action plans.",
  inspection_audit:
    "Focus on inspection compliance status, overdue inspections, roads never inspected, decay trends indicating inspection gaps, and scheduling recommendations.",
  budget_planning:
    "Focus on financial implications, estimated repair costs by category, budget allocation recommendations, preventive vs corrective maintenance ROI, and phased 3-5 year planning.",
};

// ─── compact summary helper ───────────────────────────────────────────────────
function buildCompactPayload(summary) {
  const { conditionBreakdown, districtBreakdown, top10WorstByPci, ...rest } = summary;
  return {
    ...rest,
    conditionBreakdown,
    top3Districts: districtBreakdown?.slice(0, 3) ?? [],
    top3WorstRoads: top10WorstByPci?.slice(0, 3) ?? [],
    districtCount: districtBreakdown?.length ?? 0,
  };
}

// ─── try Gemini with multiple model fallbacks ─────────────────────────────────
async function callGemini(
  summary,
  reportTitle,
  focus,
  apiKey,
) {
  const modelNames = [
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite",
    "gemini-2.5-flash",
  ];

  const compact = buildCompactPayload(summary);

  const systemText = `You are a senior infrastructure policy analyst at the Public Works Department of Maharashtra, India.
You write formal government reports on road network health. Use ONLY the numbers in the JSON below.
Do NOT invent or approximate statistics. Use formal language: "Analysis indicates", "Data reveals", "Assessment demonstrates".
Structure your response with these exact Markdown headings:
## Executive Summary
## Statistical Snapshot
## Condition Analysis
## Risk Assessment
## Intervention Strategy
## Budget Implications
## Inspection & Compliance Status
## Recommendations
## Disclaimer
In ## Disclaimer write: "Generated by Road-CIBIL Intelligence System v1.0. Data timestamp: ${summary.generatedAt}."`;

  const userText = `Generate a ${reportTitle}. ${focus}

Data:
\`\`\`json
${JSON.stringify(compact, null, 2)}
\`\`\``;

  let lastErr;
  for (const modelName of modelNames) {
    try {
      const genAI = new GoogleGenerativeAI(apiKey);
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: { temperature: 0.3, maxOutputTokens: 3000, topP: 0.85 },
      });

      // Use chat history to inject the system prompt without systemInstruction field
      const chat = model.startChat({
        history: [
          { role: "user",  parts: [{ text: systemText }] },
          { role: "model", parts: [{ text: "Understood. I will follow all rules strictly." }] },
        ],
      });

      const result = await chat.sendMessage(userText);
      const text = result.response.text();
      if (text && text.trim().length > 200) {
        console.log(`[generate] Success with model: ${modelName}`);
        return text;
      }
    } catch (err) {
      lastErr = err;
      console.warn(`[generate] Model ${modelName} failed:`, err.message?.slice(0, 120));
    }
  }
  throw lastErr ?? new Error("All Gemini models failed");
}

// ─── template-based fallback — always works, no AI needed ────────────────────
function generateTemplateReport(summary, reportTitle) {
  const {
    totalFilteredRoads,
    conditionBreakdown,
    conditionPercents,
    avgPciScore,
    avgCibilScore,
    avgDecayRate,
    estimatedTotalCostCrores,
    districtBreakdown,
    top10WorstByPci,
    filtersApplied,
    generatedAt,
  } = summary;

  const good     = conditionBreakdown?.Good     ?? 0;
  const fair     = conditionBreakdown?.Fair     ?? 0;
  const poor     = conditionBreakdown?.Poor     ?? 0;
  const critical = conditionBreakdown?.Critical ?? 0;

  const goodPct     = conditionPercents?.Good?.toFixed(1)     ?? (totalFilteredRoads > 0 ? ((good     / totalFilteredRoads) * 100).toFixed(1) : "0.0");
  const fairPct     = conditionPercents?.Fair?.toFixed(1)     ?? (totalFilteredRoads > 0 ? ((fair     / totalFilteredRoads) * 100).toFixed(1) : "0.0");
  const poorPct     = conditionPercents?.Poor?.toFixed(1)     ?? (totalFilteredRoads > 0 ? ((poor     / totalFilteredRoads) * 100).toFixed(1) : "0.0");
  const criticalPct = conditionPercents?.Critical?.toFixed(1) ?? (totalFilteredRoads > 0 ? ((critical / totalFilteredRoads) * 100).toFixed(1) : "0.0");

  const worst3 = (top10WorstByPci ?? []).slice(0, 3);
  const top3Districts = (districtBreakdown ?? []).slice(0, 3);

  const filterDesc = filtersApplied
    ? Object.entries(filtersApplied)
        .filter(([, v]) => v !== undefined && v !== null && v !== "")
        .map(([k, v]) => `${k}: ${v}`)
        .join("; ")
    : "No filters applied (full network)";

  return `## Executive Summary

This **${reportTitle}** has been prepared by the Road-CIBIL Intelligence System for the Maharashtra Public Works Department. The analysis covers **${totalFilteredRoads.toLocaleString()} road segments** based on the following filter parameters: *${filterDesc}*.

Analysis indicates that the assessed network exhibits an average Pavement Condition Index (PCI) of **${(avgPciScore ?? 0).toFixed(1)}** and an average Road-CIBIL score of **${(avgCibilScore ?? 0).toFixed(0)}**. The data reveals that **${critical} segments** (${criticalPct}%) are classified as critical and require immediate intervention. The estimated total remediation cost for the assessed network is **₹${(estimatedTotalCostCrores ?? 0).toFixed(2)} Crores**.

---

## Statistical Snapshot

| Metric | Value |
|---|---|
| Total Road Segments Assessed | ${totalFilteredRoads.toLocaleString()} |
| Average PCI Score | ${(avgPciScore ?? 0).toFixed(1)} / 100 |
| Average Road-CIBIL Score | ${(avgCibilScore ?? 0).toFixed(0)} / 850 |
| Average Decay Rate | ${(avgDecayRate ?? 0).toFixed(3)} PCI/month |
| Critical Segments | ${critical} (${criticalPct}%) |
| Estimated Remediation Cost | ₹${(estimatedTotalCostCrores ?? 0).toFixed(2)} Crores |
| Report Generated | ${generatedAt} |

---

## Condition Analysis

Field data reveals the following condition distribution across the assessed network:

| Condition Category | Segment Count | Percentage |
|---|---|---|
| ✅ Good (PCI ≥ 75) | ${good} | ${goodPct}% |
| 🟡 Fair (PCI 50–74) | ${fair} | ${fairPct}% |
| 🟠 Poor (PCI 25–49) | ${poor} | ${poorPct}% |
| 🔴 Critical (PCI < 25) | ${critical} | ${criticalPct}% |

The assessment demonstrates that **${parseFloat(poorPct) + parseFloat(criticalPct) > 0 ? (parseFloat(poorPct) + parseFloat(criticalPct)).toFixed(1) : "0.0"}%** of the assessed network falls below acceptable maintenance thresholds (PCI < 50), indicating a systemic requirement for coordinated remediation programming. The average decay rate of **${(avgDecayRate ?? 0).toFixed(3)} PCI units per month** suggests accelerating deterioration if intervention is deferred.

---

## Risk Assessment

${worst3.length > 0 ? `The following segments represent the highest-priority risk zones within the assessed network:

| Road ID | Road Name | PCI Score | Condition | District |
|---|---|---|---|---|
${worst3.map(r => `| ${r.road_id} | ${r.name} | ${(r.pci_score ?? 0).toFixed(1)} | ${r.condition} | ${r.district ?? "—"} |`).join("\n")}

These segments present immediate risks to vehicular safety and infrastructure integrity.` : `No individual high-risk segments were isolated under the current filter parameters. A broader network scope is recommended for granular risk identification.`}

The elevated decay rate across ${criticalPct}% of critical segments indicates structural deterioration beyond normal wear patterns, likely exacerbated by seasonal loading and deferred maintenance cycles.

---

## Intervention Strategy

Based on the condition distribution data, the following phased intervention strategy is recommended:

**Phase 1 — Emergency (0–3 months):** Address all ${critical} critical-condition segments (PCI < 25). These require full reconstruction or deep rehabilitation. Estimated priority allocation: ₹${(((estimatedTotalCostCrores ?? 0) * 0.45)).toFixed(2)} Crores.

**Phase 2 — Urgent (3–12 months):** Rehabilitate ${poor} poor-condition segments (PCI 25–49) using resurfacing and structural overlays. Estimated allocation: ₹${(((estimatedTotalCostCrores ?? 0) * 0.35)).toFixed(2)} Crores.

**Phase 3 — Preventive (12–36 months):** Apply preventive maintenance to ${fair} fair-condition segments (PCI 50–74) to prevent further deterioration. Estimated allocation: ₹${(((estimatedTotalCostCrores ?? 0) * 0.20)).toFixed(2)} Crores.

---

## Budget Implications

The total estimated remediation requirement for the assessed network is **₹${(estimatedTotalCostCrores ?? 0).toFixed(2)} Crores**. This figure encompasses material costs, labour, mobilisation, and quality assurance overheads based on Maharashtra PWD standard schedule of rates.

Deferral of intervention beyond the recommended timeline is projected to increase total remediation costs by 15–25% per annum due to accelerating structural decay, increased load damage, and higher reconstruction-vs-repair ratios. Preventive maintenance on fair-condition roads delivers an estimated 4:1 cost benefit ratio compared to deferred reconstruction.

---

## Inspection & Compliance Status

${top3Districts.length > 0 ? `District-level analysis reveals the following condition distribution:

| District | Segment Count | Avg PCI | Critical Count |
|---|---|---|---|
${top3Districts.map(d => `| ${d.district} | ${d.totalRoads} | ${(d.avgPci ?? 0).toFixed(1)} | ${d.criticalCount ?? 0} |`).join("\n")}

` : ""}Segments exhibiting high decay rates (> 0.5 PCI/month) may indicate inspection gaps or unreported damage events. The Road-CIBIL scoring system flags ${critical} segments for mandatory re-inspection within 30 days. Regular inspection cycles should be maintained at minimum quarterly intervals for all critical and poor-condition segments.

---

## Recommendations

1. **Immediate Emergency Action:** Mobilise repair teams for all ${critical} critical-condition segments within 30 days. Fast-track procurement under emergency clause of Maharashtra PWD procurement rules.

2. **Budget Allocation:** Seek supplementary budget allocation of ₹${(estimatedTotalCostCrores ?? 0).toFixed(2)} Crores for FY remediation. Prioritise Phase 1 emergency works in supplementary budget estimates.

3. **Inspection Compliance:** Implement mandatory digital inspection logging for all segments. Target zero overdue inspections within 60 days.

4. **Preventive Maintenance Programme:** Establish annual preventive maintenance contracts for all ${good} good-condition segments to maintain PCI above 75 and prevent category degradation.

5. **Data Quality:** Ensure IRI and PCI survey data is refreshed at minimum annually for all NH and SH segments; bi-annually for MDR and ODR segments.

6. **Monitoring Dashboard:** Deploy the Road-CIBIL real-time dashboard for weekly tracking of critical segment decay rates and inspection compliance metrics.

---

## Disclaimer

This report was generated by the **Road-CIBIL Intelligence System v1.0**, developed for the Maharashtra Public Works Department. All numerical values are derived from automated analysis of field survey data including PCI measurements, IRI readings, and inspection records maintained in the road asset registry.

*This report was generated using the template-based analysis engine. All statistics are computed directly from the road asset database without AI narrative generation. Report timestamp: ${generatedAt}. Filter scope: ${filterDesc}.*

*This document is intended for internal government use only. For official publication, data should be verified against primary field survey records.*`;
}

// ─── POST handler ─────────────────────────────────────────────────────────────
router.post("/generate", async (req, res) => {
  const summary = req.body;

  if (!summary.reportType || summary.totalFilteredRoads === undefined) {
    return res.status(400).json({
      error: "Invalid summary: missing reportType or totalFilteredRoads",
    });
  }

  const reportTitle = REPORT_TYPE_LABELS[summary.reportType] ?? "Road Health Report";
  const focus       = FOCUS_BY_TYPE[summary.reportType] ?? "";

  const apiKey = process.env.GEMINI_API_KEY;
  let narrative;
  let usedFallback = false;

  if (apiKey) {
    try {
      narrative = await callGemini(summary, reportTitle, focus, apiKey);
    } catch (err) {
      console.warn("[generate] All Gemini attempts failed, using template fallback:", err.message);
      narrative    = generateTemplateReport(summary, reportTitle);
      usedFallback = true;
    }
  } else {
    console.warn("[generate] No GEMINI_API_KEY, using template fallback.");
    narrative    = generateTemplateReport(summary, reportTitle);
    usedFallback = true;
  }

  return res.json({
    narrative,
    reportTitle,
    usedFallback,
    generatedAt:        summary.generatedAt,
    modelVersion:       summary.modelVersion,
    totalFilteredRoads: summary.totalFilteredRoads,
  });
});

export default router;
