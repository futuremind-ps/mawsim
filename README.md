# Mawsim · موسم

**The Arabic-first farm and season manager. From planting to harvest, every dunum accounted for.**

[![CI](https://github.com/futuremind-ps/mawsim/actions/workflows/ci.yml/badge.svg)](https://github.com/futuremind-ps/mawsim/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/license-MIT-green)
![Node](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue)
![Tests](https://img.shields.io/badge/tests-40%20passing-brightgreen)

Levant farmers manage seasons on paper: planting dates forgotten, irrigation missed, cost per dunum unknown until too late, labor wages disputed. Mawsim tracks fields, crop cycles, tasks, inputs, workers, harvest and sales — and computes the **true profit per dunum** while the season is still running.

Arabic-first RTL UI with an earthy olive/wheat identity. One dunum = 1000 m².

> العربية: [README.ar.md](README.ar.md)

## Features

- **Farm setup** — name, public slug, village/city, currency, dunum definition note.
- **Fields/plots** — area in dunum, soil type, water source (well/spring/network/rain-fed), location note, status; Arabic-normalized search (ة/ه, ي/ى, إ/أ, diacritics, Arabic-Indic digits).
- **Crop catalog** — 16 Levant crops (tomato, cucumber, olive, wheat, barley, potato, onion, eggplant, pepper, zucchini, watermelon, grape, fig, chickpea, lentil, thyme) with Arabic/English names, days-to-harvest range, growth stages with day offsets, seasonal irrigation intervals, typical yield kg/dunum, and a per-stage pest watch list. Custom crops supported.
- **Crop cycles** — field, crop, planting date, area planted, expected-yield override, status (growing/harvested/failed). Detail page: stage timeline, progress %, harvest window, overdue-harvest flag, next irrigation + water estimate, full economics panel.
- **Tasks** — auto-generated from the cycle (recurring irrigation, fertilize at stage offsets, preventive spray, harvest) plus manual tasks; today/overdue views; completion with actuals (water liters, input used — which deducts stock and posts cost to the cycle).
- **Inputs inventory** — fertilizer/pesticide/seed/fuel, stock, unit cost, purchases, usage that deducts stock and charges the cycle, low-stock alerts.
- **Workers** — daily wage, work logs per day/field/cycle, wage payments, balance owed per worker.
- **Harvest & sales** — harvest records (kg, grade), sales (buyer, kg, price/kg, paid/owed), buyer balances, settle-up payments.
- **Expenses** — fuel, transport, rent, repairs; allocated to a cycle or to the farm.
- **Weather log** — manual temp/rain/wind entries with threshold warnings: frost ≤ 2°C, heat ≥ 38°C, heavy rain ≥ 20 mm, strong wind ≥ 50 km/h.
- **Pest/disease log** — severity, treatment, days since treatment, re-spray due date, stage-based watch list per crop.
- **Public farm page** `/farm/:slug` — farm name/village and available produce (harvested − sold, by crop), order inquiry form with rate limiting and generic errors; no prices or private data exposed. QR code for produce crates.
- **Dashboard** — active cycles by stage, tasks due/overdue, season costs/revenue/profit, total area, low stock, weather warnings, new inquiries, wages owed.
- **Reports** — season P&L per cycle and sales/buyers as CSV with UTF-8 BOM (opens correctly in Excel), costs by category, printable season summary.
- **Platform** — auth (scrypt + HS256 tokens), per-owner isolation on every query, audit log, notifications log with a channel abstraction (log channel wired; WhatsApp/SMS documented as pluggable, not wired), PWA manifest + service worker, money in integer minor units, phone normalization.

## The engine

The pure domain engine lives in `server/src/domain.ts` (no I/O, heavily unit-tested):

1. **Catalog & timeline** — planting date + stage offsets → stage dates, harvest window (min–max days), current stage, progress %, days remaining, overdue-harvest flag.
2. **Irrigation** — interval depends on season (summer shorter than winter); next due from last irrigation; water estimate = liters-per-dunum × area; overdue alerts.
3. **Economics** — input + labor + allocated expense costs per cycle; cost/dunum, revenue, paid/owed, profit, margin %, **break-even price per kg**, yield kg/dunum vs catalog typical.
4. **Task generation** — walks the cycle generating irrigation at seasonal intervals, fertilize/spray at stage offsets, and the harvest task; de-duplicated on re-generation.
5. **Weather warnings** — simple tested thresholds (above).
6. **Pest follow-up** — days since treatment, re-spray due/overdue.
7. **Arabic text** — normalization for search, phone normalization (+970/+972 → local), slug, money parse/format, CSV with BOM.

Catalog numbers (days to harvest, irrigation intervals, typical yields) are **planning estimates for the Levant**, not agronomic prescriptions — always follow local extension guidance and product labels.

## Quickstart

Requires Node ≥ 22.5 (uses the built-in `node:sqlite`).

```bash
npm install
npm run dev        # API on :4000, web on :5173 (proxied)
```

Production:

```bash
npm run build
npm start          # serves API + built client on PORT (default 4000)
```

Docker:

```bash
docker compose up --build
```

Environment (see `.env.example`): `PORT`, `DATABASE_PATH`, `JWT_SECRET` (set a long random value in production), `SEED_DEMO` (`0` disables the demo seed).

## Demo

On an empty database Mawsim seeds a **fictional** demo farm «مزرعة الزيتون (تجريبية)» (slug `zaytoun`): 4 fields, 5 cycles at varied stages (tomato near harvest, cucumber, potato, olive, harvested+sold wheat), tasks including an overdue irrigation, inputs with a low-stock item, 4 workers with logs/payments, harvest + partially-paid sales, a frost weather warning, a pest entry, and buyer inquiries. All names and numbers are invented and labeled demo.

- Login: `demo@mawsim.app` / `demo1234`
- Public page: `/farm/zaytoun`
- Disable with `SEED_DEMO=0`. Seeding is idempotent (only on an empty DB). `npm run seed` runs it manually.

## API

All `/api` routes except health/catalog/public require `Authorization: Bearer <token>`. Every query is scoped by `owner_id`.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| GET | `/api/catalog` | Crop catalog |
| GET | `/api/public/farm/:slug` | Public farm + available produce |
| POST | `/api/public/farm/:slug/inquiries` | Order inquiry (rate-limited) |
| POST | `/api/auth/register` · `/api/auth/login` | Auth (creates farm on register) |
| GET | `/api/me` · GET/PUT `/api/farm` · GET `/api/farm/qr` | Profile, farm settings, public-page QR |
| GET/POST | `/api/fields` · PATCH/DELETE `/api/fields/:id` | Fields CRUD (`?q=` Arabic search) |
| GET/POST | `/api/cycles` · GET/PATCH/DELETE `/api/cycles/:id` | Cycles (create auto-generates tasks) |
| POST | `/api/cycles/:id/generate-tasks` | (Re)generate missing tasks |
| GET/POST | `/api/tasks` (`?filter=today\|overdue\|pending\|done`) · POST `/api/tasks/:id/complete` · PATCH/DELETE `/api/tasks/:id` | Tasks with completion actuals |
| GET/POST | `/api/inputs` · PATCH/DELETE `/api/inputs/:id` · POST `/api/inputs/:id/purchase` · `/use` | Inventory, purchases, usage |
| GET/POST | `/api/workers` · GET/PATCH `/api/workers/:id` · POST `/api/workers/:id/work-logs` · `/payments` | Workers, wages, balances |
| GET/POST | `/api/harvests` · DELETE `/api/harvests/:id` | Harvest records |
| GET/POST | `/api/sales` · POST `/api/sales/:id/payment` · DELETE `/api/sales/:id` | Sales + buyer balances |
| GET/POST | `/api/expenses` · DELETE `/api/expenses/:id` | Expenses (cycle or farm) |
| GET/POST | `/api/weather` · DELETE `/api/weather/:id` | Weather log + warnings |
| GET/POST | `/api/pests` · PATCH/DELETE `/api/pests/:id` | Pest log + re-spray tracking |
| GET | `/api/inquiries` · PATCH `/api/inquiries/:id` | Buyer inquiries |
| GET | `/api/dashboard` | Season dashboard |
| GET | `/api/reports/season.csv` · `/api/reports/sales.csv` · `/api/reports/summary` | Reports (CSV has UTF-8 BOM) |
| GET | `/api/audit` · `/api/notifications` | Audit + notification logs |

## Tech

React 19 + Vite + TypeScript (strict) · Express 4 (TypeScript strict) · SQLite via `node:sqlite` (WAL, foreign keys, versioned migrations) · dependencies only `react`, `react-dom`, `express`, `qrcode` (+ dev tooling) · tests with `node:test` (40 tests: engine unit + API integration).

```bash
npm run typecheck
npm test
npm run build
```

## Roadmap

- WhatsApp/SMS notification channels behind the existing channel abstraction (low stock, overdue irrigation, new inquiry).
- Weather API integration (forecast-based frost/heat warnings instead of manual logs only).
- Multi-season comparison and per-field history; crop rotation suggestions.
- Offline-first PWA data entry for the field (sync when back in coverage).
- Cooperative mode: multiple farms, shared buyers, aggregated available produce.
- Photos for pest identification notes; Arabic voice entry for work logs.

## Honest limitations

- Catalog agronomy numbers are planning estimates, not prescriptions; varieties, altitude, soil and water quality change everything.
- Weather is a manual log with simple thresholds — no forecast feed yet.
- Notifications are log-only; WhatsApp/SMS are documented pluggable channels, not wired.
- One farm per account; no team roles/permissions yet.
- No accounting-grade double entry, tax, or invoicing — Mawsim is a season manager, not an ERP.
- SQLite single-file storage suits a farm/cooperative scale, not a large multi-tenant SaaS.

## License

MIT © FutureMind Technologies. See [LICENSE](LICENSE), [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [SECURITY.md](SECURITY.md).
