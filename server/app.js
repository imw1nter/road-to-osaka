// ===== Road to Osaka – Express web server =====
// Serves the website (public/) and the API:
//   GET  /api/health               server status
//   GET  /api/content              home page announcement and tips (public)
//   POST /api/coach                AI coach (signed-in users)
//   GET  /api/admin/stats          site statistics (admin)
//   GET  /api/admin/users          all accounts with their runs (admin)
//   PUT  /api/admin/content        change the announcement and tips (admin)
//   POST /api/admin/reset-test     put the test account's sample data back (admin)

import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { adminAuth, db, firebaseError } from "./firebase.js";
import { ensureSeeded, resetTestData, ACCOUNT_DOMAIN, DEFAULT_CONTENT } from "./seed.js";
import { coachHandler } from "./coach.js";

const app = express();
const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");

// Pages hosted somewhere else that may call this API (the old GitHub Pages site and local testing)
const OTHER_ORIGINS = [
  "https://imw1nter.github.io",
  "http://127.0.0.1:5500",
  "http://localhost:5500",
];

app.disable("x-powered-by");
app.use(express.json({ limit: "100kb" }));

// ---------- CORS for /api ----------
app.use("/api", (req, res, next) => {
  const origin = req.headers.origin;
  let sameSite = false;
  try {
    sameSite = Boolean(origin) && new URL(origin).host === req.headers.host;
  } catch (err) {
    /* "null" or a broken Origin header */
  }
  if (origin && (sameSite || OTHER_ORIGINS.includes(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  } else if (origin) {
    return res.status(403).json({ error: "This website is not allowed to use the API." });
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  next();
});

// Server status – also explains setup problems (e.g. a missing or broken service account)
app.get("/api/health", (req, res) => {
  res.status(firebaseError ? 500 : 200).json({
    ok: !firebaseError,
    problem: firebaseError || undefined,
    geminiKey: Boolean(process.env.GEMINI_API_KEY),
    time: new Date().toISOString(),
  });
});

// Every other API route needs Firebase
app.use("/api", (req, res, next) => {
  if (firebaseError) return res.status(500).json({ error: "Server setup problem: " + firebaseError });
  next();
});

// Default data (test/admin accounts, sample runs, home content) is created on the first request
app.use("/api", async (req, res, next) => {
  await ensureSeeded();
  next();
});

// ---------- Sign-in checks ----------

// Reads the Firebase ID token from "Authorization: Bearer <token>" and checks it
async function requireUser(req, res, next) {
  try {
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    req.user = await adminAuth.verifyIdToken(token);
    next();
  } catch (err) {
    res.status(401).json({ error: "Please sign in again." });
  }
}

function requireAdmin(req, res, next) {
  if (req.user && req.user.admin === true) return next();
  res.status(403).json({ error: "Administrators only." });
}

// Wraps async routes so errors become a 500 reply instead of crashing the server
const safe = (fn) => (req, res, next) => fn(req, res, next).catch(next);

// ---------- Public routes ----------

app.get("/api/content", safe(async (req, res) => {
  const doc = await db.collection("content").doc("home").get();
  res.json(doc.exists ? doc.data() : DEFAULT_CONTENT);
}));

// ---------- Signed-in users ----------

app.post("/api/coach", requireUser, safe(coachHandler));

// ---------- Admin ----------

// Summary of one account's runs
async function runSummary(uid) {
  const snap = await db.collection("users").doc(uid).collection("runs").get();
  let km = 0;
  let last = "";
  snap.docs.forEach((d) => {
    const run = d.data();
    km += Number(run.distance) || 0;
    if (run.date > last) last = run.date;
  });
  return { runs: snap.size, km: Math.round(km * 10) / 10, lastRun: last || null };
}

app.get("/api/admin/users", requireUser, requireAdmin, safe(async (req, res) => {
  const list = await adminAuth.listUsers(1000);
  const users = await Promise.all(
    list.users.map(async (u) => {
      const idAccount = u.email && u.email.endsWith("@" + ACCOUNT_DOMAIN);
      return {
        uid: u.uid,
        name: idAccount ? u.email.split("@")[0] : u.displayName || u.email,
        login: idAccount ? "ID / password" : "Google",
        admin: Boolean(u.customClaims && u.customClaims.admin),
        created: u.metadata.creationTime,
        lastSignIn: u.metadata.lastSignInTime,
        ...(await runSummary(u.uid)),
      };
    })
  );
  users.sort((a, b) => b.km - a.km);
  res.json({ users });
}));

app.get("/api/admin/stats", requireUser, requireAdmin, safe(async (req, res) => {
  const list = await adminAuth.listUsers(1000);
  const summaries = await Promise.all(list.users.map((u) => runSummary(u.uid)));
  res.json({
    users: list.users.length,
    runs: summaries.reduce((sum, s) => sum + s.runs, 0),
    km: Math.round(summaries.reduce((sum, s) => sum + s.km, 0) * 10) / 10,
  });
}));

app.put("/api/admin/content", requireUser, requireAdmin, safe(async (req, res) => {
  const announcement = String(req.body?.announcement || "").trim().slice(0, 300);
  const tips = (Array.isArray(req.body?.tips) ? req.body.tips : [])
    .map((t) => String(t).trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, 20);
  if (!announcement && !tips.length) return res.status(400).json({ error: "Write an announcement or at least one tip." });

  const content = { announcement, tips, updatedAt: Date.now(), updatedBy: req.user.email || req.user.uid };
  await db.collection("content").doc("home").set(content);
  res.json(content);
}));

app.post("/api/admin/reset-test", requireUser, requireAdmin, safe(async (req, res) => {
  const user = await adminAuth.getUserByEmail(`test@${ACCOUNT_DOMAIN}`);
  await resetTestData(user.uid);
  res.json({ ok: true });
}));

// Unknown API address
app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));

// ---------- Website ----------
app.use(express.static(publicDir, { extensions: ["html"] }));
app.use((req, res) => res.status(404).sendFile(path.join(publicDir, "index.html")));

// ---------- Errors ----------
app.use((err, req, res, next) => {
  // express.json() marks bad or too-large request bodies with status 400 / 413
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: "The request could not be read." });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server." });
});

export default app;
