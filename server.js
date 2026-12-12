// ===== Road to Osaka – start the Express server on your computer =====
//   npm install
//   npm run dev      (reads secrets from .env)
// then open http://localhost:3000
import app from "./server/app.js";
import { ensureSeeded } from "./server/seed.js";
import { firebaseError } from "./server/firebase.js";

const PORT = process.env.PORT || 3000;

app.listen(PORT, async () => {
  console.log(`Road to Osaka is running at http://localhost:${PORT}`);
  if (firebaseError) return console.error("Fix this first:", firebaseError);
  const result = await ensureSeeded();
  console.log(result.seeded ? "Default data was created." : "Default data already exists.");
});
