// ===== Road to Osaka – Firebase Admin SDK (server side) =====
// The server uses a service account to manage users and read/write Firestore.
// The service account JSON is kept secret in the environment variable FIREBASE_SERVICE_ACCOUNT
// (Vercel → Settings → Environment Variables, or a local .env file).
// If it is missing or broken, the server still starts and /api/health explains the problem.

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

function loadServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw || !raw.trim()) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT is not set (add it in Vercel → Settings → Environment Variables, then redeploy).");
  }
  let account;
  try {
    account = JSON.parse(raw.trim());
  } catch (err) {
    const smartQuotes = /[“”]/.test(raw) ? " It contains curly quotes (“ ”) – copy it again from a plain text editor." : "";
    throw new Error(`FIREBASE_SERVICE_ACCOUNT is not valid JSON: ${err.message}.${smartQuotes}`);
  }
  if (!account.private_key || !account.client_email) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT is missing private_key or client_email – paste the whole downloaded JSON file.");
  }
  // Some hosts turn the "\n" in the private key into the two characters \ and n
  account.private_key = account.private_key.replace(/\\n/g, "\n");
  return account;
}

let adminAuth = null;
let db = null;
let firebaseError = null;

try {
  const app = getApps().length ? getApps()[0] : initializeApp({ credential: cert(loadServiceAccount()) });
  adminAuth = getAuth(app);
  db = getFirestore(app);
} catch (err) {
  firebaseError = err.message;
  console.error("Firebase Admin setup failed:", err.message);
}

export { adminAuth, db, firebaseError };
