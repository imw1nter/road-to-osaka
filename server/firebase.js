// ===== Road to Osaka – Firebase Admin SDK (server side) =====
// The server uses a service account to manage users and read/write Firestore.
// The service account JSON is kept secret in the environment variable FIREBASE_SERVICE_ACCOUNT
// (Vercel → Settings → Environment Variables, or a local .env file).

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

function loadServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT is not set");
  const account = JSON.parse(raw);
  // Some hosts turn the "\n" in the private key into the two characters \ and n
  account.private_key = account.private_key.replace(/\\n/g, "\n");
  return account;
}

const app = getApps().length ? getApps()[0] : initializeApp({ credential: cert(loadServiceAccount()) });

export const adminAuth = getAuth(app);
export const db = getFirestore(app);
