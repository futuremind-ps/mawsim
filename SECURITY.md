# Security Policy

## Reporting a vulnerability

Please report security issues privately to **futuremind.ps@gmail.com** instead of opening a public issue. Include steps to reproduce and the affected version/commit. We aim to acknowledge within a few days.

## Supported versions

Only the latest release on `main` is supported with security fixes.

## Deployment notes

- Set a long random `JWT_SECRET` in production; the built-in fallback is for development only.
- Set `SEED_DEMO=0` on real deployments so the fictional demo account is never created, or change/remove it immediately after first login.
- Serve behind HTTPS (reverse proxy) — tokens are bearer credentials.
- Back up the SQLite database file (`DATABASE_PATH`) regularly; it contains the whole farm.
- The public farm page exposes only farm name/village and available produce quantities; order inquiries are rate-limited and return generic errors. Keep the slug unguessable if you do not want the page discoverable.
