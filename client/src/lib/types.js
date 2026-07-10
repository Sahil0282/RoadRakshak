/**
 * types.js — documentation-only module.
 *
 * The original road-health-system/src/lib/types.ts contained ONLY TypeScript
 * interfaces and type aliases (RoadRecord, InspectionRecord, HealthScore, Band,
 * RoadWithScore, RegistryFilters, Complaint, ComplaintType, ComplaintSeverity,
 * ComplaintStatus, ComplaintSource, ConditionParameters). None of them emit any
 * runtime code, so in plain JavaScript this module has no exports — components
 * that previously did `import { SomeType } from "@/lib/types"` simply drop that
 * import during migration.
 *
 * Key shapes, kept here as reference:
 *
 * @typedef {"A+"|"A"|"B"|"C"|"D"|"E"} Band
 *
 * @typedef {Object} HealthScore
 * @property {number} finalCibilScore   0-100  Hybrid = 0.7×Pseudo + 0.3×ML
 * @property {string} conditionCategory "Good" | "Fair" | "Poor" | "Critical"
 * @property {number} pdi               Pavement Distress Index (0-100)
 * @property {number} pseudoCibil       Deterministic PDI-based score
 * @property {number} mlPredictedCibil  RandomForest prediction
 * @property {string} modelVersion
 * @property {number} latencyMs
 * @property {{PCI:number,IRI:number,DISTRESS:number,RSL:number,DRN:number}} parameters
 * @property {number} conditionScore    alias of finalCibilScore (0-100)
 * @property {number} rating            0-1000 = conditionScore × 10
 * @property {Band}   band
 * @property {string} bandLabel
 * @property {string} bandColor
 *
 * @typedef {"pothole"|"crack"|"waterlogging"|"debris"|"missing_signage"|
 *           "guardrail_damage"|"road_collapse"|"other"} ComplaintType
 * @typedef {"low"|"medium"|"high"|"critical"} ComplaintSeverity
 * @typedef {"new"|"acknowledged"|"in-progress"|"resolved"|"closed"} ComplaintStatus
 * @typedef {"ivr_voice"|"ivr_keypad"|"web_form"|"telegram"|"twilio_ivr"|
 *           "browser_voice"|"photo_upload"} ComplaintSource
 *
 * (RoadRecord: ~50 CSV-derived fields — see dataLoader.js's row mapping, which is
 *  the authoritative runtime construction of that shape.)
 */
export {};
