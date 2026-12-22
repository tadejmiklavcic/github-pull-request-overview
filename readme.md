# PR Report Script

## Web UI

The local dashboard uses React, TypeScript, and official shadcn/ui components.
Run `npm install` once, then `npm start` and open http://127.0.0.1:3080.
Restart the server after UI changes; the build bundles all UI assets locally.
The app does not load component code from a CDN at runtime.

Select a scan view and use **Scan repositories** for the full repository list.
**Refresh listed repos** rechecks only repos in the last results with the
previous scan's filter and login. Status tabs and search filter the results
without another GitHub request. Expand **Scan activity** to see progress.

**My PRs** shows all your open PRs from scanned repositories, including PRs with
2 or more approvals, grouped by ticket across repositories. It is collected
separately so approved PRs remain visible there even with **Needs my review**
selected. Other tabs keep their approval rules. **Refresh listed repos** also
includes repositories appearing only in **My PRs**. The CLI's
`--my-prs-pending-approval` option still shows only PRs below the approval threshold.

Results appear during scanning as each matching PR is fetched. The page checks
for updates about once a second, so you can open PRs and use search while the
remaining repositories are still being scanned. Starting a new scan clears the
old results; completed PRs stay visible if a later repository reports an error.

Component sources are in `web/components/ui`, the dashboard is in `web/main.tsx`,
and theme tokens are in `web/styles.css`. `components.json` contains the
shadcn configuration. Component documentation: https://ui.shadcn.com/docs.

The app and scanner are written in TypeScript. Python is no longer required.
Install dependencies once and start the web app:

```bash
npm install
npm start
```

Open http://127.0.0.1:3080. Restart an already running server to load the conversion.
Existing `./viewPr.sh` commands still work through a shell launcher. See
[MIGRATION.md](MIGRATION.md) for implementation and development details.

`viewPr.sh` scans the configured GitHub repositories, checks pull request approvals, groups PRs by ticket, and can generate a clickable HTML report.

Tickets are detected in PR titles, PR bodies, branch names, and commit messages. Supported ticket format:

```text
[CM-1234][F]
```

Supported projects: `DI`, `CM`, `VIV`, `ABMAT`, `AB`, `BRIEFD`, `LK`.

Supported types:

- `H` hotfix
- `B` bugfix
- `F` feature

Hotfixes and bugfixes are listed before features.

## Authentication

Use one of these:

```bash
gh auth login
```

Or:

```bash
export GITHUB_TOKEN=your_token_here
```

The token needs read access to the repositories.

## Basic Usage

Run from the repository root:

```bash
cd /Users/tadej/web_dev/di
./viewPr.sh --format html --output pr-report.html
```

Open `pr-report.html` in your browser.

If `pr-report.html` already exists, it is overwritten on the next run. Generated report files are ignored by git.

## Common Commands

Create a clickable HTML report:

```bash
./viewPr.sh --format html --output pr-report.html
```

Show only PRs with at least 2 approvals:

```bash
./viewPr.sh --only-ready --format html --output pr-report.html
```

Show PRs authored by you that do not have 2 approvals yet:

```bash
./viewPr.sh --my-prs-pending-approval --format html --output my-pending-prs.html
```

Use a specific GitHub login instead of the authenticated user:

```bash
./viewPr.sh --my-prs-pending-approval --author your-github-login --format html --output my-pending-prs.html
```

Show PRs that do not have 2 approvals and where you have not approved or requested changes yet. Plain comments do not hide PRs from this list, and comments after approval do not remove that approval:

```bash
./viewPr.sh --needs-my-review --format html --output my-review-prs.html
```

Use a specific GitHub login instead of the authenticated user:

```bash
./viewPr.sh --needs-my-review --reviewer your-github-login --format html --output my-review-prs.html
```

Create a markdown report:

```bash
./viewPr.sh > pr-report.md
```

Create a JSON report:

```bash
./viewPr.sh --format json --output pr-report.json
```

Hide progress messages:

```bash
./viewPr.sh --quiet --format html --output pr-report.html
```

Scan only specific repositories:

```bash
./viewPr.sh Preskok/core Preskok/backend --format html --output pr-report.html
```

Use a custom repo file:

```bash
./viewPr.sh --repos-file repos.txt --format html --output pr-report.html
```

`repos.txt` can contain one repo per line:

```text
Preskok/core
git@github.com:Preskok/backend.git
https://github.com/Preskok/account
```

## Output

The HTML report includes:

- ticket groups
- clickable repository links
- clickable pull request links
- approval count
- approving reviewer names
- change-request reviewer names
- unresolved feedback reviewer names
- `Ready` or `Waiting` status
- `Changes Requested` status when a review requested changes
- `Waiting For Feedback` status when your unresolved review-thread comments still need a response
- repository errors, if any

Progress is printed to stderr, so redirecting the report still works:

```bash
./viewPr.sh --format html > pr-report.html
```
