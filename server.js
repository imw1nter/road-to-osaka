// ===== Road to Osaka – start the Express server on your computer =====
//   npm install
//   npm run dev      (reads secrets from .env)
// then open http://localhost:3000
import app from "./server/app.js";
import { ensureSeeded } from "./server/seed.js";

const PORT = process.env.PORT || 3000;

app.listen(PORT, async () => {
  console.log(`Road to Osaka is running at http://localhost:${PORT}`);
  const result = await ensureSeeded();
  console.log(result.seeded ? "Default data was created." : "Default data already exists.");
});
