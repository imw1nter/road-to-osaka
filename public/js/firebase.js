// ===== Road to Osaka – Firebase login and cloud sync =====
// Sign-in with Google or with an ID and password (Firebase Authentication), runs saved in Cloud Firestore at
//   users/{uid}/runs/{runId}
// localStorage is the local copy that every page reads. This file keeps it in sync
// with the cloud and remembers changes that have not reached the server yet
// ("pending"), so nothing is lost if the page is reloaded or the network drops.

import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithPopup, signOut, GoogleAuthProvider,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  initializeFirestore, collection, doc, setDoc, deleteDoc, onSnapshot,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const OWNER_KEY = "rto-owner";     // uid of the account the local runs belong to
const PENDING_KEY = "rto-pending"; // runs saved/deleted locally but not yet confirmed by the server
const SETTINGS_PENDING_KEY = "rto-settings-pending"; // settings changed here but not yet in the cloud
const authBtn = document.getElementById("auth-btn");

// ID accounts are Firebase email/password accounts: ID "test" → test@road-to-osaka.app
const ACCOUNT_DOMAIN = "road-to-osaka.app";
const idToEmail = (id) => `${id.trim().toLowerCase()}@${ACCOUNT_DOMAIN}`;
const isIdAccount = (user) => Boolean(user && user.email && user.email.endsWith("@" + ACCOUNT_DOMAIN));

// ---------- Small helpers ----------

function notify(message) {
  let toast = document.getElementById("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    toast.className = "toast";
    toast.setAttribute("role", "status");
    document.body.append(toast);
  }
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function runsChanged() {
  window.dispatchEvent(new Event("runs-changed"));
}

function renderAuthButton(user) {
  authBtn.hidden = false;
  authBtn.replaceChildren();
  authBtn.classList.toggle("signed-in", Boolean(user));

  if (!user) {
    authBtn.textContent = "Sign in";
    authBtn.title = "Sign in with Google to save your runs in the cloud";
    return;
  }
  if (user.photoURL) {
    const img = document.createElement("img");
    img.src = user.photoURL;
    img.alt = "";
    img.width = 24;
    img.height = 24;
    img.referrerPolicy = "no-referrer";
    authBtn.append(img);
  }
  const name = isIdAccount(user)
    ? user.email.split("@")[0]
    : (user.displayName || user.email || "Account").split(" ")[0];
  authBtn.append(name);
  authBtn.title = `Signed in as ${isIdAccount(user) ? name : user.email} – click to sign out`;
}

// ---------- Sign-in dialog (Google or ID + password) ----------

function buildLoginDialog() {
  const dialog = document.createElement("dialog");
  dialog.className = "dialog dialog-small";
  dialog.id = "login-dialog";
  dialog.innerHTML = `
    <form method="dialog" class="login-form">
      <div class="dialog-head">
        <h2 data-title>Sign in</h2>
        <button type="button" class="icon-btn" data-close>✕</button>
      </div>
      <p class="stat-label">Save your runs in the cloud and use the AI coach.</p>
      <button type="button" class="btn btn-outline google-btn" data-google>Continue with Google</button>
      <div class="or"><span>or with an ID</span></div>
      <div class="form-grid">
        <div class="full">
          <label for="login-id">ID</label>
          <input id="login-id" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" required>
        </div>
        <div class="full">
          <label for="login-pw">Password</label>
          <input id="login-pw" type="password" autocomplete="current-password" minlength="6" required>
        </div>
      </div>
      <p class="form-error" data-error hidden></p>
      <div class="dialog-actions">
        <button type="button" class="link-btn" data-switch>New here? Create an account</button>
        <button type="submit" class="btn" data-submit>Sign in</button>
      </div>
    </form>`;
  document.body.append(dialog);
  return dialog;
}

const LOGIN_ERRORS = {
  "auth/invalid-credential": "Wrong ID or password.",
  "auth/wrong-password": "Wrong ID or password.",
  "auth/user-not-found": "Wrong ID or password.",
  "auth/invalid-email": "IDs can only use letters a–z, numbers and _.",
  "auth/email-already-in-use": "That ID is already taken. Try another one.",
  "auth/weak-password": "The password must be at least 6 characters.",
  "auth/too-many-requests": "Too many tries. Please wait a minute and try again.",
  "auth/operation-not-allowed": "ID sign-in is not turned on in Firebase yet (Authentication → Sign-in method → Email/Password).",
  "auth/unauthorized-domain": "This website is not allowed in Firebase yet (Authorized domains).",
  "auth/popup-blocked": "The sign-in pop-up was blocked. Allow pop-ups for this site and try again.",
};

// ---------- Pending changes (kept in localStorage, survive reloads) ----------

function readPending() {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_KEY));
    if (p && p.saves && p.deletes) return p;
  } catch (err) {
    /* broken data – start fresh */
  }
  return { saves: {}, deletes: {} };
}

function setPending(kind, id, isPending) {
  const p = readPending();
  if (isPending) p[kind][id] = true;
  else delete p[kind][id];
  localStorage.setItem(PENDING_KEY, JSON.stringify(p));
}

function pendingCount() {
  const p = readPending();
  return Object.keys(p.saves).length + Object.keys(p.deletes).length;
}

// ---------- Start ----------

const configured = !firebaseConfig.apiKey.startsWith("PASTE");

if (!configured) {
  console.info("Firebase is not configured yet – runs are saved on this device only.");
} else {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = initializeFirestore(app, {
    // Safari blocks Firestore's streaming connection ("access control checks"),
    // so use plain HTTP long-polling instead – works in every browser.
    experimentalForceLongPolling: true,
  });

  let stopListening = null;
  let stopSettings = null;

  // ---------- Sign-in dialog ----------
  const loginDialog = buildLoginDialog();
  const loginForm = loginDialog.querySelector("form");
  const loginError = loginDialog.querySelector("[data-error]");
  const idInput = loginDialog.querySelector("#login-id");
  const pwInput = loginDialog.querySelector("#login-pw");
  const submitBtn = loginDialog.querySelector("[data-submit]");
  const switchBtn = loginDialog.querySelector("[data-switch]");
  let creating = false; // false = sign in, true = create a new account

  const showLoginError = (err) => {
    loginError.textContent = typeof err === "string" ? err : LOGIN_ERRORS[err.code] || "Sign-in failed. Please try again.";
    loginError.hidden = false;
  };

  const setMode = (create) => {
    creating = create;
    loginDialog.querySelector("[data-title]").textContent = create ? "Create an account" : "Sign in";
    submitBtn.textContent = create ? "Create account" : "Sign in";
    switchBtn.textContent = create ? "Already have an account? Sign in" : "New here? Create an account";
    pwInput.autocomplete = create ? "new-password" : "current-password";
    loginError.hidden = true;
  };

  loginDialog.querySelector("[data-close]").addEventListener("click", () => loginDialog.close());
  switchBtn.addEventListener("click", () => setMode(!creating));

  loginDialog.querySelector("[data-google]").addEventListener("click", async () => {
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
      loginDialog.close();
    } catch (err) {
      console.error(err);
      if (err.code !== "auth/popup-closed-by-user" && err.code !== "auth/cancelled-popup-request") showLoginError(err);
    }
  });

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const id = idInput.value.trim().toLowerCase();
    const password = pwInput.value;
    if (!/^[a-z0-9_]{3,20}$/.test(id)) return showLoginError("IDs are 3–20 characters: letters a–z, numbers and _.");
    if (password.length < 6) return showLoginError("The password must be at least 6 characters.");

    submitBtn.disabled = true;
    try {
      if (creating) {
        const { user } = await createUserWithEmailAndPassword(auth, idToEmail(id), password);
        await updateProfile(user, { displayName: id });
        notify(`Welcome, ${id}! Your account is ready.`);
      } else {
        await signInWithEmailAndPassword(auth, idToEmail(id), password);
      }
      loginForm.reset();
      loginDialog.close();
    } catch (err) {
      console.error(err);
      showLoginError(err);
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Sign in / sign out button
  authBtn.addEventListener("click", async () => {
    if (!auth.currentUser) {
      setMode(false);
      loginDialog.showModal();
      idInput.focus();
      return;
    }
    const waiting = pendingCount();
    const question = waiting
      ? `${waiting} change(s) have not reached the cloud yet and will be lost. Sign out anyway?`
      : "Sign out? Your runs stay saved in your account.";
    if (!confirm(question)) return;
    await signOut(auth);
    // Remove this account's runs and settings from the device
    saveRuns([]);
    localStorage.removeItem(OWNER_KEY);
    localStorage.removeItem(PENDING_KEY);
    localStorage.removeItem(SETTINGS_KEY);
    localStorage.removeItem(SETTINGS_PENDING_KEY);
    runsChanged();
    window.dispatchEvent(new Event("settings-changed"));
    notify("Signed out");
  });

  // Lets other scripts (the AI coach) prove who the user is to the server
  window.getIdToken = () => (auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve(null));

  onAuthStateChanged(auth, async (user) => {
    renderAuthButton(user);

    // Administrators have the custom claim admin: true (set by the server for the "admin" account)
    let isAdmin = false;
    if (user) {
      try {
        isAdmin = (await user.getIdTokenResult()).claims.admin === true;
      } catch (err) {
        console.error(err);
      }
    }
    window.isAdmin = isAdmin;
    window.dispatchEvent(new CustomEvent("auth-changed", { detail: { signedIn: Boolean(user), isAdmin } }));

    if (stopListening) {
      stopListening();
      stopListening = null;
    }
    if (stopSettings) {
      stopSettings();
      stopSettings = null;
    }
    if (!user) {
      window.cloudSync = null;
      return;
    }

    const runsRef = collection(db, "users", user.uid, "runs");
    const owner = localStorage.getItem(OWNER_KEY);

    const settingsRef = doc(db, "users", user.uid, "profile", "settings");

    if (!owner) {
      // First sign-in on this device: every run saved as a guest needs uploading
      loadRuns().forEach((run) => setPending("saves", run.id, true));
      if (localStorage.getItem(SETTINGS_KEY)) localStorage.setItem(SETTINGS_PENDING_KEY, "1");
    } else if (owner !== user.uid) {
      // Local runs and settings belong to a different account – don't mix them in
      saveRuns([]);
      localStorage.removeItem(PENDING_KEY);
      localStorage.removeItem(SETTINGS_KEY);
      localStorage.removeItem(SETTINGS_PENDING_KEY);
    }
    localStorage.setItem(OWNER_KEY, user.uid);

    // Every add / edit / delete in runs.js is sent to Firestore and marked as pending
    // until the server confirms it.
    window.cloudSync = {
      save(run) {
        setPending("deletes", run.id, false);
        setPending("saves", run.id, true);
        return setDoc(doc(runsRef, run.id), run).then(() => setPending("saves", run.id, false));
      },
      remove(id) {
        setPending("saves", id, false);
        setPending("deletes", id, true);
        return deleteDoc(doc(runsRef, id)).then(() => setPending("deletes", id, false));
      },
      saveSettings(settings) {
        localStorage.setItem(SETTINGS_PENDING_KEY, "1");
        return setDoc(settingsRef, settings).then(() => localStorage.removeItem(SETTINGS_PENDING_KEY));
      },
    };
    console.info("Cloud sync on for", user.email);

    // Send anything that did not reach the server before (guest runs, offline changes, reloads)
    const p = readPending();
    const localRuns = new Map(loadRuns().map((r) => [r.id, r]));
    Object.keys(p.saves).forEach((id) => {
      const run = localRuns.get(id);
      if (run) window.cloudSync.save(run).catch((err) => console.error("Upload failed:", err));
      else setPending("saves", id, false);
    });
    Object.keys(p.deletes).forEach((id) => {
      window.cloudSync.remove(id).catch((err) => console.error("Delete failed:", err));
    });
    const waiting = pendingCount();
    if (waiting) {
      console.info(`Uploading ${waiting} change(s) that were not in the cloud yet`);
      notify(`Syncing ${waiting} change${waiting > 1 ? "s" : ""} with your account…`);
    }

    // Settings (goal, paces, weekly structure, edits, own plan): the newest version wins
    stopSettings = onSnapshot(
      settingsRef,
      (snapshot) => {
        const local = loadSettings();
        const localPending = localStorage.getItem(SETTINGS_PENDING_KEY);
        if (!snapshot.exists()) {
          // Nothing in the cloud yet – upload what this device has
          if (localStorage.getItem(SETTINGS_KEY)) window.cloudSync.saveSettings(local).catch((err) => console.error(err));
          return;
        }
        const server = snapshot.data();
        if (localPending && (local.updatedAt || 0) > (server.updatedAt || 0)) {
          window.cloudSync.saveSettings(local).catch((err) => console.error("Settings upload failed:", err));
        } else if ((server.updatedAt || 0) !== (local.updatedAt || 0)) {
          localStorage.removeItem(SETTINGS_PENDING_KEY);
          saveSettings(server, { fromCloud: true });
          console.info("Settings loaded from the cloud");
        }
      },
      (err) => console.error("Settings sync error:", err)
    );

    // Live updates from the server. Local changes that are still pending win,
    // so a run is never lost while it is on its way to the cloud.
    stopListening = onSnapshot(
      runsRef,
      (snapshot) => {
        const pending = readPending();
        const local = new Map(loadRuns().map((r) => [r.id, r]));
        const serverIds = new Set();

        const merged = [];
        snapshot.docs.forEach((d) => {
          const run = d.data();
          serverIds.add(run.id);
          if (pending.deletes[run.id]) return;                       // deleted here, not yet on server
          merged.push(pending.saves[run.id] && local.has(run.id) ? local.get(run.id) : run);
        });
        Object.keys(pending.saves).forEach((id) => {
          if (!serverIds.has(id) && local.has(id)) merged.push(local.get(id)); // new here, not yet on server
        });

        saveRuns(merged);
        runsChanged();
        const left = pendingCount();
        console.info(`Sync: ${snapshot.size} runs in the cloud` + (left ? `, ${left} change(s) still uploading` : ""));
      },
      (err) => {
        console.error("Sync error:", err);
        notify("Cloud sync stopped. Your runs are still saved on this device.");
      }
    );
  });
}
