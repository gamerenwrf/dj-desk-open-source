# Contributing to DJ Desk

Use Node.js 24 LTS. Start with `npm ci` and `npm run demo` to explore a fresh local workspace without accessing production data.

Before submitting a proposed change:

- Describe the problem and expected behavior. Include the browser, viewport and version if relevant.
- Keep the change focused. Use TypeScript types and the existing component patterns.
- Add a regression test when changing behavior. Run `npm test`, the Python schema tests, `npm run build` and, for demo changes, `npm run demo:check`.
- Never include real client names, contact details, financial records, backups, NML exports or credentials. Use the synthetic fixtures.
- Do not change money units, UTC storage or backup format without migration and compatibility tests.
- Use the security reporting process for vulnerabilities instead of public issues.

Translations and accessibility improvements are welcome. The user interface currently uses Russian and RUB; changes to internationalization must preserve the existing financial semantics.

By proposing code for inclusion, confirm that you have the right to contribute it under the repository license.
