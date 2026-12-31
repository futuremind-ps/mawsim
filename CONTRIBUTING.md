# Contributing to Mawsim

Thanks for helping Levant farmers run better seasons.

## Setup

```bash
npm install
npm run dev
```

Node ≥ 22.5 required (`node:sqlite`).

## Before opening a PR

```bash
npm run typecheck   # strict TypeScript, zero errors
npm test            # engine unit + API integration (node:test)
npm run build
```

## Guidelines

- **Arabic-first**: user-facing strings in Arabic (RTL); keep technical identifiers in English.
- **Engine first**: agronomy/economics logic belongs in the pure `server/src/domain.ts` with unit tests. Catalog changes (new crops, stage offsets, intervals, yields, watch lists) should cite a source or local practice in the PR description — numbers are planning estimates, label them as such.
- **Owner isolation**: every query must be scoped by `owner_id`. Add an isolation assertion when adding endpoints.
- **Money** is integer minor units end to end; never floats for money.
- **Dependencies**: runtime deps are intentionally only `react`, `react-dom`, `express`, `qrcode`. Discuss before adding more.
- **Demo data** must stay fictional and labeled as demo.
- Small, focused PRs with tests beat large ones.

## Reporting bugs

Include steps to reproduce, expected vs actual behavior, and (for agronomy numbers) the crop/region/season involved.
