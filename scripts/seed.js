// ===== Road to Osaka – create the default data by hand =====
//   npm run seed           create test/admin accounts, sample runs and home content (once)
//   npm run seed -- --force   create them again even if they already exist
import { seedDefaultData } from "../server/seed.js";

const force = process.argv.includes("--force");
const result = await seedDefaultData({ force });
console.log(result.seeded ? "Done: default data created." : "Default data already exists (use --force to create it again).");
process.exit(0);
