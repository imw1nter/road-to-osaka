# Road to Osaka 🏃

A marathon training hub for the Osaka Marathon 2027, built for the Web Programming course.

**Live site:** https://road-to-osaka.vercel.app

## How it works

| Part | Technology | Where it runs |
|---|---|---|
| Web server | **Node.js + Express** (`server/app.js`) | Vercel (cloud) – serverless function |
| Website | HTML, CSS, JavaScript (`public/`) | Served by the Express server |
| Login | Firebase Authentication – ID + password, or Google | Google Cloud |
| Database | Cloud Firestore | Google Cloud (Seoul) |
| AI coach | Google Gemini API, called by the Express server | Vercel → Google |
| Map | Leaflet + OpenStreetMap | Browser |

## Default data (created when the server first starts)

`server/seed.js` runs once and creates:

| Account (ID) | Password | Role |
|---|---|---|
| `test` | `test1234` | Normal user with 3 weeks of sample runs and a default training plan |
| `admin` | `admin1234` | Administrator – can open the **Admin** page |

It also creates the home page announcement and training tips.
The passwords can be changed with the environment variables `TEST_PASSWORD` and `ADMIN_PASSWORD`.

## API (Express routes)

| Method | Address | Who | What it does |
|---|---|---|---|
| GET | `/api/health` | anyone | Server status |
| GET | `/api/content` | anyone | Home page announcement and tips |
| POST | `/api/coach` | signed-in users | AI weekly review / question |
| GET | `/api/admin/stats` | admin | Number of accounts, runs, total km |
| GET | `/api/admin/users` | admin | All accounts with their runs |
| PUT | `/api/admin/content` | admin | Change the announcement and tips |
| POST | `/api/admin/reset-test` | admin | Put the test account's sample data back |

## Pages

`index.html` home · `log.html` run log · `stats.html` charts · `plan.html` training plan · `coach.html` AI coach · `race.html` race info · `admin.html` admin

## Run it on your computer

1. Install Node.js 20.6 or newer.
2. `npm install`
3. Copy `.env.example` to `.env` and fill in `FIREBASE_SERVICE_ACCOUNT` and `GEMINI_API_KEY`.
4. `npm run dev` and open http://localhost:3000

## Deploy

Push to GitHub → Vercel builds it automatically. Vercel needs the environment variables
`FIREBASE_SERVICE_ACCOUNT`, `GEMINI_API_KEY` (and optionally `TEST_PASSWORD`, `ADMIN_PASSWORD`).

## Project structure

```
api/index.js          Vercel entry point (runs the Express app)
server/app.js         Express app: routes, sign-in checks, static website
server/seed.js        Default data: test/admin accounts, sample runs, content
server/coach.js       AI coach (Gemini)
server/firebase.js    Firebase Admin SDK
server.js             Starts the server on your computer
scripts/seed.js       npm run seed – create the default data by hand
public/               The website (HTML, CSS, JavaScript)
firestore.rules       Firestore security rules
```

## Progress
- [x] Week 1 – Page structure, layout and navigation
- [x] Week 2 – Run log (form, list, pace, localStorage)
- [x] Week 3 – Charts, personal bests, weather API
- [x] Week 4 – Firebase login and cloud sync
- [x] Week 5 – AI coach, training plan, customizable plan, race info
- [x] Express server – default accounts, admin page, server content
- [x] Week 6 – Testing, polish, final report
