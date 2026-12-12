// ===== Road to Osaka – Admin page =====
// Talks to the Express server's admin API. The server checks that the signed-in user
// really is an administrator, so hiding this page is only for convenience.

async function adminApi(method, path, body) {
  const token = window.getIdToken ? await window.getIdToken() : null;
  if (!token) throw new Error("Please sign in with the admin account.");
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The server did not answer.");
  return data;
}

function cell(text, className) {
  const td = document.createElement("td");
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

function shortDate(value) {
  if (!value) return "–";
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

async function loadStats() {
  const s = await adminApi("GET", "/api/admin/stats");
  document.getElementById("stat-users").textContent = s.users;
  document.getElementById("stat-runs").textContent = s.runs;
  document.getElementById("stat-km").textContent = s.km + " km";
}

async function loadUsers() {
  const list = document.getElementById("user-list");
  list.replaceChildren();
  const { users } = await adminApi("GET", "/api/admin/users");

  users.forEach((u) => {
    const tr = document.createElement("tr");
    const name = cell(u.name);
    if (u.admin) {
      const badge = document.createElement("span");
      badge.className = "edited-tag";
      badge.textContent = "admin";
      name.append(badge);
    }
    tr.append(
      name,
      cell(u.login, "stat-label"),
      cell(u.runs),
      cell(u.km + " km"),
      cell(u.lastRun ? shortDate(u.lastRun) : "–"),
      cell(shortDate(u.created), "stat-label")
    );
    list.append(tr);
  });
}

async function loadContent() {
  const response = await fetch(`${API_BASE}/api/content`);
  const content = await response.json();
  document.getElementById("content-announcement").value = content.announcement || "";
  document.getElementById("content-tips").value = (content.tips || []).join("\n");
}

async function loadAll() {
  try {
    await Promise.all([loadStats(), loadUsers(), loadContent()]);
  } catch (err) {
    document.getElementById("content-status").textContent = err.message;
  }
}

document.getElementById("reload-users").addEventListener("click", loadAll);

document.getElementById("content-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.getElementById("content-status");
  status.textContent = "Saving…";
  try {
    await adminApi("PUT", "/api/admin/content", {
      announcement: document.getElementById("content-announcement").value,
      tips: document.getElementById("content-tips").value.split("\n"),
    });
    status.textContent = "Saved – the home page shows it now.";
  } catch (err) {
    status.textContent = err.message;
  }
});

document.getElementById("reset-test").addEventListener("click", async () => {
  if (!confirm("Replace all runs and settings of the test account with the sample data?")) return;
  const status = document.getElementById("reset-status");
  status.textContent = "Resetting…";
  try {
    await adminApi("POST", "/api/admin/reset-test");
    status.textContent = "Done – sample data restored.";
    loadAll();
  } catch (err) {
    status.textContent = err.message;
  }
});

// Show the admin area only to administrators
window.addEventListener("auth-changed", (e) => {
  document.getElementById("admin-locked").hidden = e.detail.isAdmin;
  document.getElementById("admin-area").hidden = !e.detail.isAdmin;
  if (e.detail.isAdmin) loadAll();
});
