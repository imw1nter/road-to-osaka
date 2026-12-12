// ===== Road to Osaka – AI coach (Gemini) =====
// Used by the Express route POST /api/coach. The Gemini API key stays on the server
// (environment variable GEMINI_API_KEY) and never reaches the browser.

// Which Gemini models to use is worked out from the list of models your API key can use
// (Google retires old model names, so they are not hard-coded). Fast "flash-lite" models first.
const FALLBACK_MODELS = ["gemini-flash-lite-latest", "gemini-flash-latest"];
const TIMEOUT_MS = 15000; // give up on one model after 15 seconds
const MAX_MODELS = 3;     // try at most 3 models per request

// Simple limit: 10 requests per user per 10 minutes (per server instance)
const LIMIT = 10;
const WINDOW_MS = 10 * 60 * 1000;
const recentCalls = new Map();

const SYSTEM_PROMPT = `You are a friendly, experienced marathon running coach inside the "Road to Osaka" training app.
The runner is preparing for the Osaka Marathon. Their goal time, race date and days left are in the "goal" part of the data.
You receive their goal, this week's training plan with what was completed, weekly distances and recent runs as JSON.
Rules:
- Base every comment on the data. Mention real numbers (km, paces, dates) when useful. Do not invent runs.
- Be encouraging but honest. Keep advice practical and specific to the next 7 days.
- Paces are in min:sec per km. Distances in km.
- If notes mention pain or injury, advise rest and seeing a doctor or physiotherapist; do not diagnose.
- Plain text only. You may use short "- " bullet lines and **bold** for a few key words. No headings, no tables.`;

function rateLimited(uid) {
  const now = Date.now();
  const calls = (recentCalls.get(uid) || []).filter((t) => now - t < WINDOW_MS);
  if (calls.length >= LIMIT) return true;
  calls.push(now);
  recentCalls.set(uid, calls);
  return false;
}

// Keep only the fields we expect, with size limits
function cleanContext(ctx) {
  if (!ctx || typeof ctx !== "object") return null;
  const text = (v, max = 60) => String(v ?? "").slice(0, max);
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

  return {
    goal: { time: text(ctx.goal?.time), marathonPace: text(ctx.goal?.marathonPace), raceDate: text(ctx.goal?.raceDate), daysLeft: num(ctx.goal?.daysLeft) },
    today: text(ctx.today, 10),
    planWeek: {
      number: num(ctx.planWeek?.number),
      phase: text(ctx.planWeek?.phase),
      plannedKm: num(ctx.planWeek?.plannedKm),
      doneKm: num(ctx.planWeek?.doneKm),
      sessions: list(ctx.planWeek?.sessions, 7).map((s) => ({
        day: text(s.day, 3), date: text(s.date, 10), title: text(s.title), pace: text(s.pace, 12),
        status: text(s.status, 10), loggedKm: num(s.loggedKm),
      })),
    },
    weeklyKm: list(ctx.weeklyKm, 8).map((w) => ({ week: text(w.week, 10), km: num(w.km) })),
    recentRuns: list(ctx.recentRuns, 20).map((r) => ({
      date: text(r.date, 10), type: text(r.type, 12), km: num(r.km), time: text(r.time, 10),
      pace: text(r.pace, 12), effort: num(r.effort), notes: text(r.notes, 120),
    })),
  };
}

// POST /api/coach – req.user is set by the requireUser middleware in app.js
export async function coachHandler(req, res) {
  if (!process.env.GEMINI_API_KEY) {
    return res.status(500).json({ error: "The server is missing its AI API key." });
  }
  if (rateLimited(req.user.uid)) {
    return res.status(429).json({ error: "Too many requests. Please wait a few minutes." });
  }

  // Check the request body
  const body = req.body; // parsed by express.json()
  const mode = body?.mode;
  const question = String(body?.question || "").trim().slice(0, 300);
  const context = cleanContext(body?.context);

  if (!["review", "ask"].includes(mode) || !context) {
    return res.status(400).json({ error: "Invalid request." });
  }
  if (mode === "ask" && !question) {
    return res.status(400).json({ error: "Please type a question." });
  }

  const task = mode === "review"
    ? `Write my weekly training review in about 120–170 words:
1) how this week is going compared with the plan (one or two sentences),
2) 2–3 bullet points of what to focus on in the next 7 days,
3) one short motivating sentence about Osaka.`
    : `Answer my question in at most 120 words, using my data where it helps.
Question: ${question}`;

  const prompt = `${task}\n\nMy training data (JSON):\n${JSON.stringify(context)}`;

  // Ask Gemini (with fallback models when one is busy)
  const result = await askGemini(prompt);
  if (result.text) return res.status(200).json({ text: result.text });
  return res.status(result.status).json({ error: result.error });
}


// ---------- Choosing a model ----------

let modelCache = null; // { list, savedAt } – reused for 6 hours

function rankModel(name) {
  let score = 0;
  if (name.endsWith("-latest")) score -= 100;      // aliases always point to a current model
  if (name.includes("lite")) score -= 10;          // lite = fastest, least busy
  if (name.includes("preview")) score += 20;       // previews change often
  const version = parseFloat((name.match(/gemini-(\d+(\.\d+)?)/) || [])[1] || 0);
  return score - version;                          // newer versions first
}

async function getModels() {
  if (modelCache && Date.now() - modelCache.savedAt < 6 * 3600 * 1000) return modelCache.list;
  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("List models failed: " + response.status);
    const data = await response.json();
    const names = (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => m.name.replace(/^models\//, ""))
      .filter((n) => n.startsWith("gemini") && n.includes("flash"))
      .filter((n) => !/(image|tts|audio|live|embed|vision|exp|thinking|computer|robotics)/.test(n))
      .sort((x, y) => rankModel(x) - rankModel(y));
    if (!names.length) throw new Error("No flash models in the list");
    modelCache = { list: names, savedAt: Date.now() };
    console.log("Models available:", names.slice(0, 6).join(", "));
    return names;
  } catch (err) {
    console.error("Could not list models, using defaults:", err.message);
    return FALLBACK_MODELS;
  }
}

// ---------- Asking Gemini ----------

async function askGemini(prompt) {
  let lastStatus = 502;
  const available = await getModels();
  const models = [process.env.GEMINI_MODEL, ...available]
    .filter(Boolean)
    .filter((m, i, all) => all.indexOf(m) === i)
    .slice(0, MAX_MODELS);

  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const started = Date.now();

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.6, maxOutputTokens: 2048 },
          }),
        }
      );

      if (response.ok) {
        const data = await response.json();
        const text = (data.candidates?.[0]?.content?.parts || [])
          .filter((p) => !p.thought)
          .map((p) => p.text || "")
          .join("")
          .trim();
        console.log(`${model} answered in ${Date.now() - started} ms`);
        if (text) return { text };
        console.error("Empty reply from", model, JSON.stringify(data).slice(0, 500));
        lastStatus = 502;
      } else {
        lastStatus = response.status;
        console.error("Gemini error", model, response.status, (await response.text()).slice(0, 300));
        if (response.status === 404) modelCache = null; // model list is out of date – reload next time
        // 401 / 403 = wrong key: trying another model will not help
        if ([401, 403].includes(response.status)) break;
      }
    } catch (err) {
      lastStatus = err.name === "AbortError" ? 503 : 502;
      console.error(err.name === "AbortError" ? `${model} took too long` : "Could not reach Gemini:", err.message);
    } finally {
      clearTimeout(timer);
    }
  }

  const busy = lastStatus === 429 || lastStatus === 503;
  return {
    status: busy ? 503 : 502,
    error: busy
      ? "The AI coach is very busy right now. Please try again in a minute."
      : "The AI service is not available right now.",
  };
}
