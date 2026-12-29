# The Makers Bazar — Backend

Vendure API, background worker, PostgreSQL migrations, marketplace plugins, Socket.IO chat, email templates, and backend contracts.

## Requirements

- Node.js 22.12 or newer
- npm 10 or newer
- PostgreSQL for multi-instance production, or persistent SQLite for a single-instance deployment

## Local setup

```bash
npm install
cp .env.example apps/api/.env
```

For local SQLite development, set `APP_ENV=dev`, `DB=sqlite`, and `DB_PATH=./data/marketplace.sqlite` in `apps/api/.env`.

Run the API and background worker together:

```bash
npm run dev
```

The worker processes application status emails, approval credentials, and other queued jobs. If `SMTP_HOST` is empty, emails are written to `apps/api/test-emails/` for local development; they are not delivered to an inbox. To receive real email, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and `EMAIL_FROM` in `apps/api/.env` and restart the API and worker. For separate processes, run `npm run dev:api` and `npm run dev:worker` from `apps/api`.

## Production

Configure all required values from `.env.example`, then run:

```bash
npm ci
npm run build
npm run start
```

The production entry point supervises both the Vendure API and worker. On Hostinger, use Node.js 22, run `npm run build`, and start `apps/api/dist/production.js`. Keep the SQLite database and uploaded files outside the deployment directory using the paths documented in `.env.example`, so a redeployment cannot replace live data.

Frontend code and public storefront assets belong in the separate frontend repository.

## Storefront category selections

Super admins manage Organic Shop by Category at `/dashboard/super-admin/organic-homepage` in the frontend. Selections, ordering and optional category thumbnail assets are saved per channel in `marketplace_storefront_section`. Public cards resolve current catalog names and codes, and omit inactive categories, descendants of inactive parents and deleted categories. No category names or IDs are seeded by this feature.

Apply `AddStorefrontSections1798113600000` when deploying to a production database with schema synchronization disabled. Deploy the backend API before the matching frontend. Local development synchronizes the new table on API startup. Run `npm run verify:storefront-categories --workspace @marketplace/api` to check access rules, channel isolation, selection validation and the migration.
