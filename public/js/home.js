// ===== Road to Osaka – Home page stats =====

function renderHomeStats() {
  const runs = loadRuns();

  // This week (Monday to today)
  const weekStart = startOfWeek();
  const thisWeek = runs.filter((r) => toLocalDate(r.date) >= weekStart);
  const week = summarize(thisWeek);
  document.getElementById("week-distance").textContent = week.distance.toFixed(1) + " km";
  document.getElementById("week-count").textContent = `${week.count} run${week.count === 1 ? "" : "s"}`;

  // Average pace over the last 7 days
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setHours(0, 0, 0, 0);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  const recent = summarize(runs.filter((r) => toLocalDate(r.date) >= sevenDaysAgo));
  document.getElementById("avg-pace").textContent = formatPace(recent.pace);

  // Longest run so far
  if (runs.length) {
    const longest = runs.reduce((best, r) => (r.distance > best.distance ? r : best));
    document.getElementById("longest-run").textContent = longest.distance.toFixed(1) + " km";
    document.getElementById("longest-date").textContent = formatDate(longest.date);
  } else {
    document.getElementById("longest-run").textContent = "0.0 km";
    document.getElementById("longest-date").textContent = "no runs yet";
  }
}

document.addEventListener("DOMContentLoaded", renderHomeStats);
window.addEventListener("runs-changed", renderHomeStats);

// ---------- Announcement and training tip from the Express server (GET /api/content) ----------
async function loadSiteContent() {
  const box = document.getElementById("site-news");
  if (!box) return;
  try {
    const response = await fetch(`${API_BASE}/api/content`);
    if (!response.ok) throw new Error("Content request failed: " + response.status);
    const content = await response.json();
    const tips = Array.isArray(content.tips) ? content.tips : [];
    document.getElementById("news-announcement").textContent = content.announcement || "";
    document.getElementById("news-tip").textContent = tips.length ? tips[Math.floor(Math.random() * tips.length)] : "";
    box.querySelector(".news-tip").hidden = !tips.length;
    box.hidden = !content.announcement && !tips.length;
  } catch (err) {
    console.warn("Could not load site content:", err.message);
  }
}

document.addEventListener("DOMContentLoaded", loadSiteContent);
