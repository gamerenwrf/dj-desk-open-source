# DJ Desk

[Русская документация](README.ru.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

DJ Desk is a self-hosted organizer for independent DJs and event sound technicians. It keeps bookings, payments, contact details, setlists and event preparation in one mobile-friendly workspace.

## What you can do

- Track upcoming gigs, agreed fees, deposits and remaining balances.
- Keep contacts and reusable equipment or preparation checklists.
- Organize a music collection and ordered setlists; import Traktor NML metadata with a preview and export setlists as CSV.
- Export and restore records as JSON without replacing existing records. Large backups up to 20 MB are supported.
- Run a private, single-owner installation without AI APIs or audio uploads.

The current interface is in Russian, with Russian rubles and configurable time zone. English-language UI and multi-user accounts are not implemented. Traktor is a third-party product; DJ Desk is independent and not affiliated with Native Instruments.

## Screenshots

The dashboard below uses the built-in synthetic demo records.

![Desktop dashboard](docs/screenshots/desktop.png)

[Mobile dashboard (390px viewport)](docs/screenshots/mobile.png)

## Try it locally

Requirements: Node.js 24 LTS and npm. No Cloudflare account or payment details are required for the local demo.

```sh
npm ci
npm run demo
```

Open the loopback address printed by the command and use its generated password. The demo creates a separate temporary local D1 database populated with fictional bookings, transactions, contacts and setlists. It does not import your data or access a deployed database. Press Ctrl+C to stop; demo changes are discarded on normal exit.

## Set up your own workspace

1. Install the dependencies with `npm ci`.
2. Run `npm run auth:setup` in a fresh installation. Save the generated random owner access token in your password manager. The script creates an ignored `.dev.vars` with its SHA-256 verifier (`DJ_PASSWORD_SHA256`) and an independent signing secret (`DJ_SESSION_SECRET`), not the raw token. It refuses to overwrite an existing secret file.
3. Run `npm run build` and `npm run db:local`.
4. Run `npm run preview` and open the local address displayed by Wrangler. Use your own password.

For production, set the two values from the generated local secret file as Worker secrets. Use HTTPS and a perimeter such as Cloudflare Access; never deploy the demo. For an existing installation, back up your data, apply all migrations including `0004_login_rate_limit.sql`, then replace the old password secret with the generated verifier and rotate the session secret.

For a real installation, create your own Cloudflare D1 database and Pages project, replace the placeholder ID in `wrangler.jsonc`, apply migrations and configure the two secrets through Cloudflare. See the [Russian deployment guide](README.ru.md#deployment) for the full checklist. Cloudflare plan limits apply. Keep your installation owner-only; no public registration is available.

## Development

React, TypeScript, Vite, Tailwind, Recharts and Cloudflare Pages/Workers with D1. The Worker serves the same-origin API. Financial amounts are integer kopecks, and timestamps are stored in UTC.

```sh
npm test
python -m unittest discover -s tests -p schema_test.py -v
npm run build
npm run demo:check
npm run privacy:check
npm audit --audit-level=high
```

The automated checks cover authentication, origin checks, financial calculations, NML import routes, database relationships and backups. `demo:check` exercises the actual local Worker and demo database. Browser test instructions and limits are in [README.ru.md](README.ru.md); architecture notes are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Privacy and project boundaries

The application stores event and contact records on your own configured D1 database. It stores track metadata, not audio files. NML import parses the source locally and does not send original track paths to the API. Backups and contact data are private: never put them in issues, pull requests or Git. See [SECURITY.md](SECURITY.md) and [the security review](docs/SECURITY_REVIEW.md).

## Contributing

Feedback, reproducible bug reports, translations and tests are welcome. Use synthetic data when reporting issues. See [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow.

The source is licensed under the ISC license. Third-party dependencies retain their respective licenses.
