# Continuous integration

Two workflows run the checks (`C-CI-001`, `C-CI-002`; decision `D-656`). Hand-written.

## Pull requests and `dev`: `.github/workflows/ci.yml`

Runs on every pull request (into `dev` or `main`) and on every push to `dev`. The push run is
the one the **Release** pull request (`dev` → `main`, opened by `release-pr.yml` with the
workflow token, which starts no pull_request run) shows as its checks; see
`docs/deployment.md`, "Releasing".

Required to merge. It runs every check, split over parallel jobs so the run takes about three
minutes instead of seven:

| Job | What it runs |
|---|---|
| Checks | `spec:check`, `db:check-migrations`, `format:check`, `lint`, `typecheck`, `build`, the CSP check on `public/.htaccess` |
| Unit tests (1/3 to 3/3) | `vitest run --shard=k/3`; the three together run every test file once |
| Database | migrations from scratch, `db lint`, advisors, the generated types diff, every pgTAP file but `70_properties` |
| Property walk (1/4 to 4/4) | `00_helpers` and `70_properties`, two of the eight seeds each |
| Browser tests | the production build in Chromium against the local stack: `npm run test:e2e` |
| CI passed | succeeds only if every job above succeeded |

The property walk took about five of the six pgTAP minutes. Its seeds are independent, so each
job walks two of them: the job sets `budget_tests.prop_shard` to `k/4` for the `postgres` role
(as the superuser `supabase_admin`) before the run, and the test keeps only the seeds at
positions k and k + 4. Every invariant is checked on every seed. Only the 23 coverage thresholds (for example "the runs exercised at least
150 accepted boundary operations") are skipped on a split run, because each one counts the
walks of all eight seeds together. `main.yml` checks them.

A new push to a pull request cancels the run it makes stale.

### Required to merge

Two rulesets (Settings > Rules > Rulesets), **Protect main** and **Protect dev**, active since
2026-12-21: a pull request and the check **CI passed** are required, and neither branch can be
force-pushed or deleted. `main` accepts merge commits only, for the Release pull request. Only
that one check is named: it depends on all the others, so jobs can be added or renamed without
changing the rule, as long as they are listed in its `needs`.

## After a merge, and every night: `.github/workflows/main.yml`

Allowed to be slow; never cancelled, so every merge commit is checked.

| Job | What it runs |
|---|---|
| Unit tests | every test file, unsplit, with coverage (the figures are in the run's summary; no threshold) |
| Frontend | everything the Checks job runs, then a production-style build (placeholder `VITE_` values) whose `dist/index.html`, `dist/.htaccess` and shipped CSP are checked as `deploy.yml` checks them |
| Database | migrations, `db lint`, advisors, types diff, then every pgTAP file in one database, unsplit: the property walk's coverage thresholds run here |
| Browser tests | as on a pull request |
| HTTP smoke test | the full local stack (`supabase start`) and `npm run db:smoke` |

The nightly run catches tests that start failing because of the date: the database tests use
today's date. A red run on `main` is fixed by a new pull request.

## Browser tests

`e2e/` holds the few journeys that unit tests with a mocked database cannot prove (`D-672`):

- sign up, create a budget, plan a category, record an expense, start a new period, sign out and
  in, switch the language;
- import a PDF statement (an anonymised fixture written as a real PDF) and give its rows one
  category;
- an axe scan (WCAG 2.1 A and AA) of the 13 pages, light and dark.

They run on the production build, served with the Content-Security-Policy of `public/.htaccess`,
and fail on any error in the browser console. They sign up throwaway users and refuse to run
against anything but a local Supabase. With the stack running (`npx supabase start`):

```bash
npm run test:e2e
```

`npx playwright install chromium` downloads the browser once; `E2E_CHANNEL=chrome npm run test:e2e`
uses the installed Chrome instead, with a profile of its own.

## Running a split locally

```bash
npx vitest run --shard=2/3 --maxWorkers=2
```

```bash
docker exec supabase_db_budget-tracker psql -U supabase_admin -d postgres -c "alter role postgres set budget_tests.prop_shard = '2/4'"
```

```bash
npx supabase test db supabase/tests/database/00_helpers.test.sql supabase/tests/database/70_properties.test.sql
```

```bash
docker exec supabase_db_budget-tracker psql -U supabase_admin -d postgres -c "alter role postgres reset budget_tests.prop_shard"
```

`supabase db reset` does not clear a role setting; reset it as above when done.
