/**
 * IVR routes — Express Router mounted at /api/ivr in index.js.
 *
 * Migrated one endpoint at a time from road-health-system/src/app/api/ivr/*.
 * Each handler below preserves the original request/response behavior exactly.
 *
 * Stack-change adaptations (NOT behavior changes to the API contract):
 *   - env var NEXT_PUBLIC_APP_URL  ->  APP_URL  (locked decision)
 *   - default local URL/port       ->  http://localhost:4000 (Express port)
 */
import { Router } from "express";
import { getIVRComplaints, addIVRComplaint } from "../store/complaintStore.js";

const router = Router();

// ─── TwiML helper (audit R6) ─────────────────────────────────
// Twilio requires Content-Type: text/xml on webhook responses; Express would
// otherwise default to text/html. Mirrors the Next twimlResponse() helper.
function twimlResponse(res, xml) {
  res.set("Content-Type", "text/xml; charset=utf-8").send(xml);
}

/**
 * GET /api/ivr/complaints
 * (migrated from src/app/api/ivr/complaints/route.ts)
 *
 * Returns all IVR complaints from the in-memory store.
 * The dashboard polls this endpoint.
 */
router.get("/complaints", (req, res) => {
  const complaints = getIVRComplaints().sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  // Compute quick stats
  const total = complaints.length;
  const byStatus = { new: 0, acknowledged: 0, "in-progress": 0, resolved: 0, closed: 0 };
  const byType = {};
  const bySeverity = {};
  const byDivision = {};
  const byDistrict = {};

  complaints.forEach((c) => {
    byStatus[c.status]++;
    byType[c.complaint_type] = (byType[c.complaint_type] || 0) + 1;
    bySeverity[c.severity] = (bySeverity[c.severity] || 0) + 1;
    byDivision[c.division] = (byDivision[c.division] || 0) + 1;
    byDistrict[c.district] = (byDistrict[c.district] || 0) + 1;
  });

  res.json({
    total,
    stats: { byStatus, byType, bySeverity, byDivision, byDistrict },
    complaints,
  });
});

/**
 * GET /api/ivr/status
 * (migrated from src/app/api/ivr/status/route.ts)
 *
 * Health-check / debug endpoint. Shows whether Twilio and Gemini are configured,
 * and the IVR flow URLs. Useful during setup and demo.
 */
router.get("/status", (req, res) => {
  const appUrl = process.env.APP_URL || "http://localhost:4000";
  const hasTwilioSid = !!process.env.TWILIO_ACCOUNT_SID;
  const hasTwilioToken = !!process.env.TWILIO_AUTH_TOKEN;
  const hasTwilioPhone = !!process.env.TWILIO_PHONE_NUMBER;
  const hasGemini = !!process.env.GEMINI_API_KEY;

  const complaints = getIVRComplaints();

  res.json({
    status: "ok",
    config: {
      appUrl,
      twilioSid: hasTwilioSid ? `${process.env.TWILIO_ACCOUNT_SID.slice(0, 8)}...` : "NOT SET",
      twilioToken: hasTwilioToken ? "SET (hidden)" : "NOT SET ⚠️",
      twilioPhone: process.env.TWILIO_PHONE_NUMBER || "NOT SET ⚠️",
      geminiKey: hasGemini ? `${process.env.GEMINI_API_KEY.slice(0, 10)}...` : "NOT SET ⚠️",
    },
    ivrFlow: {
      step1_webhook: `${appUrl}/api/ivr/voice`,
      step2_record: `${appUrl}/api/ivr/record?lang=hi`,
      step3_handleRecording: `${appUrl}/api/ivr/handle-recording?lang=hi`,
      step4_processRecording: `${appUrl}/api/ivr/process-recording`,
      dashboard: `${appUrl}/api/ivr/complaints`,
    },
    twilioWebhookSetup: {
      instructions: [
        "1. Go to https://console.twilio.com/us1/develop/phone-numbers/manage/incoming",
        `2. Click on your number: ${process.env.TWILIO_PHONE_NUMBER || "+12187898977"}`,
        `3. Set 'A CALL COMES IN' webhook to: ${appUrl}/api/ivr/voice (HTTP POST)`,
        "4. Save the configuration",
        "NOTE: If using localhost, use ngrok to create a public URL first:",
        "  ngrok http 4000",
        "  Then update APP_URL in .env with the ngrok https URL",
      ],
    },
    store: {
      totalComplaints: complaints.length,
      latestComplaint: complaints.length > 0 ? complaints[complaints.length - 1] : null,
    },
  });
});

/* ═══════════════════════════════════════════════════════════════════════════
 * POST /api/ivr/voice
 * (migrated from src/app/api/ivr/voice/route.ts)
 *
 * Twilio webhook — called when someone dials the Twilio number.
 * This is the ENTRY POINT of the phone IVR flow:
 *
 *   1. Greet caller in Hindi
 *   2. Ask language preference via <Gather> (press 1/2/3)
 *   3. If no input, default to Hindi and go to record step
 *
 * Flow: voice → gather-language → record → handle-recording (TwiML) + process-recording (async)
 *
 * Stack adaptations only: `await req.formData()` → req.body (express.urlencoded, R8),
 * NEXT_PUBLIC_APP_URL → APP_URL, default port 3000 → 4000.
 * ═══════════════════════════════════════════════════════════════════════════ */

router.post("/voice", (req, res) => {
  const appUrl = process.env.APP_URL || "https://localhost:4000";

  // Check if this is a Gather callback (caller pressed a digit)
  const digits = req.body?.Digits ?? null;

  if (digits) {
    // Caller selected a language — go to record
    return redirectToRecord(res, appUrl, digits);
  }

  // Initial greeting + language selection
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Aditi" language="hi-IN">
    नमस्ते! रोड रक्षक हेल्पलाइन में आपका स्वागत है।
  </Say>
  <Pause length="1"/>
  <Gather numDigits="1" action="${appUrl}/api/ivr/voice" method="POST" timeout="5">
    <Say voice="Polly.Aditi" language="hi-IN">
      कृपया अपनी भाषा चुनें।
      हिंदी के लिए 1 दबाएं।
      English ke liye 2 dabayein.
      मराठी साठी 3 दबा.
    </Say>
  </Gather>
  <Say voice="Polly.Aditi" language="hi-IN">
    कोई इनपुट नहीं मिला। हम हिंदी में आगे बढ़ रहे हैं।
  </Say>
  <Redirect method="POST">${appUrl}/api/ivr/record?lang=hi</Redirect>
</Response>`;

  return twimlResponse(res, twiml);
});

function redirectToRecord(res, appUrl, digits) {
  const langMap = { "1": "hi", "2": "en", "3": "mr" };
  const lang = langMap[digits] || "hi";

  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Redirect method="POST">${appUrl}/api/ivr/record?lang=${lang}</Redirect>
</Response>`;

  return twimlResponse(res, twiml);
}

// Twilio sometimes sends GET on initial webhook
router.get("/voice", (req, res) => {
  const appUrl = process.env.APP_URL || "https://localhost:4000";
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Redirect method="POST">${appUrl}/api/ivr/voice</Redirect>
</Response>`;
  return twimlResponse(res, twiml);
});

/* ═══════════════════════════════════════════════════════════════════════════
 * POST /api/ivr/record
 * (migrated from src/app/api/ivr/record/route.ts)
 *
 * After language selection, this route tells the caller to describe
 * their road issue and starts recording.
 *
 * Query param: ?lang=hi|en|mr
 *
 * Flow: voice → gather-language → THIS → <Record> → handle-recording + process-recording
 * ═══════════════════════════════════════════════════════════════════════════ */

const PROMPTS = {
  hi: {
    voice: "Polly.Aditi",
    langAttr: "hi-IN",
    message:
      "धन्यवाद। कृपया बीप के बाद सड़क की समस्या बताएं। " +
      "सड़क का नाम, जगह, जिला, और समस्या का विवरण बताएं। " +
      "जितना हो सके विस्तार से बोलें। अधिकतम 60 सेकंड।",
    noInput: "कोई आवाज़ नहीं मिली। कृपया दोबारा कॉल करें। धन्यवाद।",
  },
  en: {
    voice: "Polly.Aditi",
    langAttr: "en-IN",
    message:
      "Thank you. After the beep, please describe the road problem. " +
      "Mention the road name, location, district, and a detailed description. " +
      "You have up to 60 seconds.",
    noInput: "We didn't receive any input. Please call again. Thank you.",
  },
  mr: {
    voice: "Polly.Aditi",
    langAttr: "mr-IN",
    message:
      "धन्यवाद। कृपया बीप नंतर रस्त्याची समस्या सांगा। " +
      "रस्त्याचे नाव, ठिकाण, जिल्हा आणि तपशील सांगा। " +
      "जास्तीत जास्त 60 सेकंद बोला.",
    noInput: "आम्हाला कोणताही आवाज मिळाला नाही. कृपया पुन्हा कॉल करा. धन्यवाद.",
  },
};

function recordHandler(req, res) {
  const appUrl = process.env.APP_URL || "https://localhost:4000";
  const lang = req.query.lang || "hi";
  const prompt = PROMPTS[lang] || PROMPTS.hi;

  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${prompt.voice}" language="${prompt.langAttr}">
    ${prompt.message}
  </Say>
  <Pause length="1"/>
  <Record
    maxLength="60"
    action="${appUrl}/api/ivr/handle-recording?lang=${lang}"
    recordingStatusCallback="${appUrl}/api/ivr/process-recording"
    recordingStatusCallbackMethod="POST"
    recordingStatusCallbackEvent="completed"
    playBeep="true"
    trim="trim-silence"
    timeout="5"
    transcribe="false"
  />
  <Say voice="${prompt.voice}" language="${prompt.langAttr}">
    ${prompt.noInput}
  </Say>
</Response>`;

  return twimlResponse(res, twiml);
}

router.post("/record", recordHandler);
router.get("/record", recordHandler); // original: GET delegates to POST

/* ═══════════════════════════════════════════════════════════════════════════
 * POST /api/ivr/handle-recording
 * (migrated from src/app/api/ivr/handle-recording/route.ts)
 *
 * Called by Twilio immediately after the caller STOPS speaking (the <Record> action URL).
 * This runs synchronously during the call — caller hears this response.
 *
 * We give them a ticket number, ask if they want to file another complaint,
 * or hang up.
 *
 * The actual AI processing happens ASYNC via /api/ivr/process-recording
 * (recordingStatusCallback).
 * ═══════════════════════════════════════════════════════════════════════════ */

const MESSAGES = {
  hi: {
    voice: "Polly.Aditi",
    langAttr: "hi-IN",
    thankYou: "धन्यवाद! आपकी शिकायत दर्ज हो गई है।",
    ticket: "आपका टिकट नंबर है:",
    another: "एक और शिकायत दर्ज करने के लिए 1 दबाएं। कॉल समाप्त करने के लिए 2 दबाएं या लाइन पर रहें।",
    goodbye: "रोड रक्षक को कॉल करने के लिए धन्यवाद। हमारी टीम जल्द से जल्द कार्रवाई करेगी। नमस्ते।",
  },
  en: {
    voice: "Polly.Aditi",
    langAttr: "en-IN",
    thankYou: "Thank you! Your complaint has been recorded.",
    ticket: "Your ticket number is:",
    another: "Press 1 to file another complaint. Press 2 or stay on the line to end the call.",
    goodbye: "Thank you for calling RoadRakshak. Our team will take action soon. Goodbye.",
  },
  mr: {
    voice: "Polly.Aditi",
    langAttr: "mr-IN",
    thankYou: "धन्यवाद! तुमची तक्रार नोंदवली गेली आहे.",
    ticket: "तुमचा तिकीट क्रमांक आहे:",
    another: "आणखी एक तक्रार नोंदवण्यासाठी 1 दबा. कॉल संपवण्यासाठी 2 दबा.",
    goodbye: "रोड रक्षक ला कॉल केल्याबद्दल धन्यवाद. आमची टीम लवकरच कार्यवाही करेल. नमस्कार.",
  },
};

function handleRecordingHandler(req, res) {
  const appUrl = process.env.APP_URL || "https://localhost:4000";
  const lang = req.query.lang || "hi";
  const msg = MESSAGES[lang] || MESSAGES.hi;

  // Twilio sends recording details in the form data
  const digits = req.body?.Digits ?? null;

  // If caller pressed 1 (file another), redirect to record
  if (digits === "1") {
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Redirect method="POST">${appUrl}/api/ivr/record?lang=${lang}</Redirect>
</Response>`;
    return twimlResponse(res, twiml);
  }

  // If caller pressed 2, hang up
  if (digits === "2") {
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${msg.voice}" language="${msg.langAttr}">${msg.goodbye}</Say>
  <Hangup/>
</Response>`;
    return twimlResponse(res, twiml);
  }

  // Generate short ticket ID
  const ticketId = `RK-${Date.now().toString().slice(-6)}`;

  // Thank the caller, give ticket, ask if they want another
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${msg.voice}" language="${msg.langAttr}">
    ${msg.thankYou}
    ${msg.ticket} ${ticketId.split("").join(". ")}.
  </Say>
  <Pause length="1"/>
  <Gather numDigits="1" action="${appUrl}/api/ivr/handle-recording?lang=${lang}" method="POST" timeout="5">
    <Say voice="${msg.voice}" language="${msg.langAttr}">
      ${msg.another}
    </Say>
  </Gather>
  <Say voice="${msg.voice}" language="${msg.langAttr}">
    ${msg.goodbye}
  </Say>
  <Hangup/>
</Response>`;

  return twimlResponse(res, twiml);
}

router.post("/handle-recording", handleRecordingHandler);
router.get("/handle-recording", handleRecordingHandler); // original: GET delegates to POST

/* ═══════════════════════════════════════════════════════════════════════════
 * POST /api/ivr/process-recording
 * (migrated from src/app/api/ivr/process-recording/route.ts — the store that
 * used to live in this file was extracted to ../store/complaintStore.js, R2)
 *
 * Twilio's recordingStatusCallback hits this AFTER the recording is fully saved.
 * This is the ASYNC pipeline (caller has already hung up or moved on):
 *
 *   1. Download audio from Twilio (WAV format)
 *   2. Send to Gemini 1.5 Flash for transcription
 *   3. Send transcript to Gemini for structured parsing
 *   4. Store structured complaint in memory
 *
 * Twilio form fields we receive:
 *   RecordingUrl, RecordingSid, RecordingStatus, RecordingDuration,
 *   CallSid, AccountSid, From, To
 * ═══════════════════════════════════════════════════════════════════════════ */

router.post("/process-recording", async (req, res) => {
  try {
    // Twilio sends form-encoded data (parsed by express.urlencoded, R8)
    const recordingUrl = req.body?.RecordingUrl ?? null;
    const recordingSid = req.body?.RecordingSid ?? null;
    const recordingStatus = req.body?.RecordingStatus ?? null;
    const callerNumber = req.body?.From ?? null;
    const callSid = req.body?.CallSid ?? null;
    const recordingDuration = req.body?.RecordingDuration ?? null;

    console.log("📞 Recording callback received:", {
      recordingUrl,
      recordingSid,
      recordingStatus,
      callerNumber,
      duration: recordingDuration,
    });

    // Twilio sends multiple status callbacks — only process "completed"
    if (recordingStatus && recordingStatus !== "completed") {
      console.log(`⏳ Ignoring status: ${recordingStatus}`);
      return res.json({ status: "waiting", recordingStatus });
    }

    if (!recordingUrl) {
      console.error("❌ No RecordingUrl in callback");
      return res.status(400).json({ error: "No recording URL" });
    }

    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const geminiKey = process.env.GEMINI_API_KEY;

    if (!sid || !token) {
      console.error("❌ Missing TWILIO_ACCOUNT_SID or TWILIO_AUTH_TOKEN");
      return res.status(500).json({ error: "Server misconfigured" });
    }

    // ── Step 1: Download audio from Twilio ─────────────────
    // Twilio recordings are available as .wav or .mp3
    // Use .wav for best quality with Gemini
    const audioFileUrl = `${recordingUrl}.wav`;
    const authHeader = "Basic " + Buffer.from(`${sid}:${token}`).toString("base64");

    console.log(`⬇️ Downloading: ${audioFileUrl}`);

    const audioRes = await fetch(audioFileUrl, {
      headers: { Authorization: authHeader },
      redirect: "follow", // Twilio may 302 redirect
    });

    if (!audioRes.ok) {
      // Retry with .mp3 if .wav fails
      console.warn(`⚠️ WAV download failed (${audioRes.status}), trying MP3...`);
      const mp3Res = await fetch(`${recordingUrl}.mp3`, {
        headers: { Authorization: authHeader },
        redirect: "follow",
      });
      if (!mp3Res.ok) {
        console.error(`❌ Both WAV and MP3 download failed: ${mp3Res.status}`);
        return res.status(500).json({ error: "Failed to download recording" });
      }
      var audioBuffer = await mp3Res.arrayBuffer();
      var mimeType = "audio/mp3";
    } else {
      var audioBuffer = await audioRes.arrayBuffer();
      var mimeType = "audio/wav";
    }

    console.log(`🎵 Audio downloaded: ${audioBuffer.byteLength} bytes (${mimeType})`);

    // ── Step 2: Transcribe with Gemini ─────────────────────
    let transcript;

    if (geminiKey) {
      transcript = await transcribeWithGemini(audioBuffer, mimeType, geminiKey);
    } else {
      transcript = "[No Gemini API key — transcription unavailable]";
    }

    console.log(`📝 Transcript: "${transcript}"`);

    // ── Step 3: Parse with Gemini LLM ──────────────────────
    let parsed;

    if (geminiKey && transcript && !transcript.startsWith("[")) {
      parsed = await parseComplaintWithGemini(transcript, geminiKey);
    } else {
      parsed = {
        complaint_type: "other",
        severity: "medium",
        road_name: "unknown",
        landmark: "unknown",
        district: "unknown",
        division: "unknown",
        description_en: transcript,
        urgency_score: 5,
        language_detected: "unknown",
      };
    }

    console.log(`🧠 Parsed:`, JSON.stringify(parsed));

    // ── Step 4: Store complaint ────────────────────────────
    const complaint = {
      id: `RK-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      source: "twilio_ivr",
      callerNumber: callerNumber || "unknown",
      callSid: callSid || undefined,
      recordingSid: recordingSid || undefined,
      audioUrl: recordingUrl || undefined,
      rawTranscript: transcript,
      complaint_type: parsed.complaint_type || "other",
      severity: parsed.severity || "medium",
      road_name: parsed.road_name || "unknown",
      landmark: parsed.landmark || "unknown",
      district: parsed.district || "unknown",
      division: parsed.division || "unknown",
      description_en: parsed.description_en || transcript,
      urgency_score: parsed.urgency_score || 5,
      language_detected: parsed.language_detected || "unknown",
      status: "new",
    };

    addIVRComplaint(complaint);
    console.log(`✅ Complaint stored: ${complaint.id} | Type: ${complaint.complaint_type} | District: ${complaint.district}`);

    return res.json({ success: true, id: complaint.id });
  } catch (err) {
    console.error("❌ IVR Processing Error:", err);
    return res.status(500).json({ error: "Processing failed", detail: String(err) });
  }
});

// ─── Gemini Audio Transcription ──────────────────────────────

async function transcribeWithGemini(
  audioBuffer,
  mimeType,
  apiKey
) {
  const base64Audio = Buffer.from(audioBuffer).toString("base64");

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: base64Audio,
                  },
                },
                {
                  text: `Transcribe this audio recording exactly as spoken.
The speaker is reporting a road problem in India, likely speaking Hindi, Marathi, or English (or a mix).
Return ONLY the transcription text. Do not add any commentary, labels, or formatting.
If the audio is unclear, transcribe whatever you can understand.`,
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 1024,
          },
        }),
      }
    );

    if (!res.ok) {
      const errorBody = await res.text();
      console.error(`Gemini transcription API error (${res.status}):`, errorBody);
      return `[Transcription failed: HTTP ${res.status}]`;
    }

    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!text) {
      console.error("Gemini returned no text:", JSON.stringify(data));
      return "[Transcription returned empty]";
    }

    return text.trim();
  } catch (err) {
    console.error("Gemini transcription fetch error:", err);
    return `[Transcription error: ${String(err)}]`;
  }
}

// ─── Gemini Complaint Parsing ────────────────────────────────

async function parseComplaintWithGemini(
  transcript,
  apiKey
) {
  const fallback = {
    complaint_type: "other",
    severity: "medium",
    road_name: "unknown",
    landmark: "unknown",
    district: "unknown",
    division: "unknown",
    description_en: transcript,
    urgency_score: 5,
    language_detected: "unknown",
  };

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `You are a road complaint parser for Maharashtra, India.

A citizen called to report a road problem. Extract structured data from their transcript.

Transcript: "${transcript}"

Maharashtra divisions and districts:
- Konkan: Mumbai, Mumbai Suburban, Thane, Palghar, Raigad, Ratnagiri, Sindhudurg
- Pune: Pune, Satara, Sangli, Solapur, Kolhapur
- Nashik: Nashik, Dhule, Nandurbar, Jalgaon, Ahmednagar
- Aurangabad: Chhatrapati Sambhajinagar, Jalna, Beed, Hingoli, Parbhani, Latur, Osmanabad, Nanded
- Amravati: Amravati, Akola, Yavatmal, Buldhana, Washim
- Nagpur: Nagpur, Wardha, Bhandara, Gondia, Chandrapur, Gadchiroli

Return ONLY valid JSON, no markdown fences, no extra text:
{
  "complaint_type": "pothole" | "crack" | "waterlogging" | "debris" | "missing_signage" | "guardrail_damage" | "road_collapse" | "other",
  "severity": "low" | "medium" | "high" | "critical",
  "road_name": "road name or highway number mentioned, or unknown",
  "landmark": "nearest landmark or specific location detail, or unknown",
  "district": "exact Maharashtra district name, or unknown",
  "division": "Konkan" | "Pune" | "Nashik" | "Aurangabad" | "Amravati" | "Nagpur" | "unknown",
  "description_en": "clean English summary in 1-2 sentences",
  "urgency_score": 1-10,
  "language_detected": "hi" | "mr" | "en" | "unknown"
}`,
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 512,
          },
        }),
      }
    );

    if (!res.ok) {
      console.error(`Gemini parse API error (${res.status}):`, await res.text());
      return fallback;
    }

    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";

    // Clean any markdown fences
    const cleaned = text
      .replace(/```json\s*/gi, "")
      .replace(/```\s*/g, "")
      .trim();

    return JSON.parse(cleaned);
  } catch (err) {
    console.error("Gemini parse error:", err);
    return fallback;
  }
}

export default router;
