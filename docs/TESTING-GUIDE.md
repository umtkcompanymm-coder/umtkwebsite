# 🧪 UMTK Testing Guide

## Automated checks

Run from the project root (use separate terminals where needed):

```bash
cd client && npm test
cd client && npm run build
cd server && npm test
```

The server API suite uses an isolated database per test-file worker (`realestate_test_<pid>`, created and dropped by `test/helpers.js`) and must never be pointed at production data. Leftover databases from an interrupted run are swept by `test/sweep-test-dbs.mjs` before the suite starts. Because each worker owns its database, `node --test --test-concurrency=3` (what `npm test` runs) can execute three files at once — the suite finishes in roughly a third of the serial time.

## Architecture review §1 numbers (guard)

`docs/ARCHITECTURE-REVIEW.md` §1 holds 88 numbers (74 checkable) that `scripts/check-arch-review-numbers.mjs` recomputes from the source tree and compares. CI job `arch-review-numbers` fails when they drift. The guard counts the **working tree**: untracked source files under `server/src`, `client/src` and `shared/` are counted like tracked ones (until 2026-11-30 it counted `git ls-files` only, which left WIP files such as `pages/admin/panel/*` out and split local runs from the doc). Every run still prints a ⚠️ list of untracked source files, because a clean CI checkout only sees them once they are committed.

Recompute the numbers in the **same commit** in these three cases:

1. **Source files were added** (`server/src`, `client/src`, `shared/`) — untracked files are already counted, so update the doc in the same commit as the files:

   ```bash
   git status --short                                  # note the new files
   node scripts/check-arch-review-numbers.mjs --diff    # review the number diff
   node scripts/check-arch-review-numbers.mjs --update  # write §1 numbers
   ```

   CI checks out committed files only, so the new files, `docs/ARCHITECTURE-REVIEW.md` and the changelog entry must land in the same commit; otherwise CI computes lower counts. `--update` refuses (exit 1, writes nothing) when an anchor is missing or ambiguous or a number cannot be located — fix the anchor/regex first, never hand-edit.

2. **Tracked code under `server/src`/`client/src`/`shared/` changed** — any commit that changes imports or one of the anchored file sizes. Run `--diff`, then `--update`, in that commit.

3. **Schema or migration changed** (`server/src/schema.sql`, `server/src/migrations/**`) — table/route counts change. Run the same sequence.

After `--update`, run `node scripts/check-arch-review-numbers.mjs` (must report 74/74) and `node scripts/check-arch-review-numbers.mjs --self-test`, then add the `docs/CODE-CHANGELOG.md` entry. `--pending` is read-only and exits 0; it lists the untracked source files rather than recomputing numbers, and never edits the doc. Do not hand-edit §1 numbers: `--update` preserves comma/Myanmar-digit formatting and refuses instead of guessing.

## Browser smoke and accessibility checks

Start the API on port `3001` and the Vite client on port `5173`, then run:

```bash
cd server
npm run test:a11y
```

This scans the public home, listings, contact, login, and one seeded property-detail page with axe-core, and verifies the API is reachable. Seed at least one active property before expecting the detail-page check to run.

## PDF test report

Generate the report from the repository's HTML report template:

```bash
cd server
node scripts/gen-test-report-pdf.mjs "../docs/Test-Report.html" "../docs/Test-Report.pdf"
```

The generator requires Chrome/Chromium and embeds the Pyidaungsu font so Myanmar text renders correctly. Keep generated reports outside production secrets and review their output path before sharing.

## Manual coverage checklist

Use a seeded staging database and test each public route (`/`, `/properties`, `/properties/:id`, `/knowledge`, `/about`, `/contact`, `/favorites`, `/login`) and each Admin section: Dashboard, Properties, Clients, Transactions, Agents, Inquiries, Knowledge, Announcements, Sales Stats, Market Watch, Reports, AI, **Chatbot FAQs**, Map, Settings, Backup/Restore, Administration, Help, and About.

For every section verify loading, empty state, search/filter, pagination, create/edit/delete permissions, responsive layout, Myanmar/English text, dark mode, and error/toast handling. For Chatbot FAQs additionally verify bilingual answers, enable/disable behavior, website chatbot matching, and disabled FAQ exclusion. For integrations, explicitly test SMTP email delivery, Telegram `getMe`/webhook/`/start`, cloud backup credentials, PDF/Excel, and persistent uploads on the target deployment.

## Current verification notes

- Client unit tests cover 1113 tests (117 test files).
- Server API/security tests cover 971 tests (incl. `api-numeric-types.test.js` — PostgreSQL NUMERIC ကို response တွင် number အဖြစ်သာ ရောက်ရန် chart Y-axis guard).
- Client production build succeeds.
- Accessibility checks cover the five public routes above; authenticated admin pages and interactive map drawing/editing still require manual/browser scenario testing.
- Vite currently prints a non-blocking circular `vendor -> react -> vendor` chunk warning.
- The browser suite does not authenticate into every Admin section; those flows require the manual checklist above.
- External integrations (Telegram, SMTP, MEGA, production PostgreSQL/storage) are not contacted by the default automated suite unless explicitly configured.
