/**
 * Shared in-memory complaint store (audit risk R2).
 *
 * In the Next.js app this store lived INSIDE src/app/api/ivr/process-recording/route.ts
 * and was imported by other routes via `import { ... } from "../process-recording/route"`.
 * Express has no equivalent "import from another route file", so the store is extracted
 * here as a standalone module that every route imports. The behavior is identical:
 *   - backed by globalThis so it survives module re-evaluation (e.g. --watch reloads)
 *   - in-memory only; resets when the process restarts (same as the Next version)
 *
 * @typedef {Object} IVRComplaint
 * @property {string} id
 * @property {string} timestamp
 * @property {"twilio_ivr"|"browser_voice"|"web_form"} source
 * @property {string} [callerNumber]
 * @property {string} [callSid]
 * @property {string} [recordingSid]
 * @property {string} [audioUrl]
 * @property {string} rawTranscript
 * @property {string} complaint_type
 * @property {string} severity
 * @property {string} road_name
 * @property {string} landmark
 * @property {string} district
 * @property {string} division
 * @property {string} description_en
 * @property {number} urgency_score
 * @property {string} language_detected
 * @property {"new"|"acknowledged"|"in-progress"|"resolved"|"closed"} status
 */

const globalStore = globalThis;
if (!globalStore._ivrComplaints) {
  globalStore._ivrComplaints = [];
}

/** @returns {IVRComplaint[]} */
export function getIVRComplaints() {
  return globalStore._ivrComplaints || [];
}

/** @param {IVRComplaint} c */
export function addIVRComplaint(c) {
  if (!globalStore._ivrComplaints) globalStore._ivrComplaints = [];
  globalStore._ivrComplaints.push(c);
  console.log(`📦 Store now has ${globalStore._ivrComplaints.length} complaints`);
}
