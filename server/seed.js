// ===== Road to Osaka – default data created when the server is first deployed =====
// - Two accounts with an ID and password: "test" (normal user) and "admin" (administrator)
// - Sample runs and a default training-plan setting for the test account
// - Default site content (announcement and training tips) shown on the home page
// It runs once: a marker document meta/seed records that it is done.

import { adminAuth, db } from "./firebase.js";

export const ACCOUNT_DOMAIN = "road-to-osaka.app"; // ID "test" signs in as test@road-to-osaka.app
const SEED_VERSION = 1;

const ACCOUNTS = [
  { id: "test", password: () => process.env.TEST_PASSWORD || "test1234", admin: false },
  { id: "admin", password: () => process.env.ADMIN_PASSWORD || "admin1234", admin: true },
];

export const DEFAULT_CONTENT = {
  announcement: "Welcome to Road to Osaka! Log your runs, follow your plan and ask the AI coach for feedback.",
  tips: [
    "Most of your running should be easy – you should be able to hold a conversation.",
    "Increase your weekly distance by about 10% at most.",
    "Practise your race-day breakfast and gels on long runs.",
    "Every fourth week, run a little less so your body can recover.",
    "Sleep is training too – aim for 7–9 hours.",
    "On race day, start slower than goal pace for the first 5 km.",
  ],
};

const DEFAULT_SETTINGS = {
  goalTime: 3 * 3600 + 30 * 60,
  raceDate: "2027-02-28",
  planStart: "2026-11-16",
  paces: { easy: null, long: null, marathon: null, tempo: null, interval: null },
  runDays: [1, 2, 3, 5, 6],
  longRunDay: 6,
  overrides: {},
  customPlan: null,
};

// "YYYY-MM-DD" for a date some days before today
function daysAgo(days) {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

// Three weeks of sample training for the test account
function sampleRuns() {
  const runs = [
    [20, "Easy", 8, 2960, 4, "Easy start to the week"],
    [19, "Intervals", 10, 2880, 8, "5 x 1 km"],
    [17, "Easy", 7, 2590, 3, ""],
    [15, "Long run", 18, 6300, 6, "Felt strong"],
    [13, "Easy", 8, 2950, 4, ""],
    [12, "Tempo", 11, 3190, 7, "6 km at tempo pace"],
    [10, "Easy", 7, 2600, 3, "Recovery run"],
    [8, "Long run", 20, 7000, 6, "Last 5 km at marathon pace"],
    [6, "Easy", 8, 2980, 4, ""],
    [5, "Intervals", 10, 2850, 8, "6 x 1 km"],
    [3, "Easy", 7, 2620, 3, ""],
    [1, "Long run", 22, 7790, 7, "Hilly route"],
  ];
  return runs.map(([ago, type, distance, seconds, effort, notes], i) => ({
    id: `seed${String(i + 1).padStart(2, "0")}`,
    date: daysAgo(ago),
    type,
    distance,
    seconds,
    effort,
    notes,
    createdAt: new Date(Date.now() - ago * 86400000).toISOString(),
  }));
}

// Creates the account if it does not exist yet, and returns its uid
async function ensureAccount({ id, password, admin }) {
  const email = `${id}@${ACCOUNT_DOMAIN}`;
  let user;
  try {
    user = await adminAuth.getUserByEmail(email);
  } catch (err) {
    if (err.code !== "auth/user-not-found") throw err;
    user = await adminAuth.createUser({ email, password: password(), displayName: id });
    console.log(`Created account "${id}"`);
  }
  await adminAuth.setCustomUserClaims(user.uid, admin ? { admin: true } : null);
  return user.uid;
}

// Replaces the test account's runs and settings with the sample data
export async function resetTestData(uid) {
  const runsRef = db.collection("users").doc(uid).collection("runs");
  const old = await runsRef.get();
  const batch = db.batch();
  old.docs.forEach((d) => batch.delete(d.ref));
  sampleRuns().forEach((run) => batch.set(runsRef.doc(run.id), run));
  batch.set(db.collection("users").doc(uid).collection("profile").doc("settings"), {
    ...DEFAULT_SETTINGS,
    updatedAt: Date.now(),
  });
  await batch.commit();
}

export async function seedDefaultData({ force = false } = {}) {
  const marker = db.collection("meta").doc("seed");
  const done = await marker.get();
  if (done.exists && done.data().version >= SEED_VERSION && !force) return { seeded: false };

  const uids = {};
  for (const account of ACCOUNTS) uids[account.id] = await ensureAccount(account);

  await resetTestData(uids.test);
  await db.collection("content").doc("home").set({ ...DEFAULT_CONTENT, updatedAt: Date.now() });
  await marker.set({ version: SEED_VERSION, at: new Date().toISOString() });

  console.log("Default data created: accounts test/admin, sample runs, settings, home content");
  return { seeded: true };
}

// Called by the server on start-up: seeds once, and never runs twice at the same time
let seeding = null;
export function ensureSeeded() {
  if (!seeding) {
    seeding = seedDefaultData().catch((err) => {
      console.error("Seeding failed:", err.message);
      seeding = null; // try again on the next request
      return { seeded: false, error: err.message };
    });
  }
  return seeding;
}
