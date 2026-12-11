# TypeScript App

The app and CLI now use TypeScript on Node.js. Python is no longer required.

Install and start from this directory:

```bash
npm install
npm start
```

Open http://127.0.0.1:3080. Authenticate with `gh auth login`, or set `GITHUB_TOKEN` / `GH_TOKEN`.

The existing commands still work:

```bash
./viewPr.sh --needs-my-review --format html --output my-review-prs.html
./viewPr.sh --my-prs-pending-approval --format html --output my-pending-prs.html
./viewPr.sh --format json --output pr-report.json
```

You can also run `npm run report -- --needs-my-review --format json`.

`viewPr.sh` is now a shell launcher that compiles and runs the TypeScript CLI.
`npm start` compiles and starts the TypeScript server. `server.mjs` remains a
compatibility entry point after `npm run build`.

The browser retains all four views, search, scan progress, and refresh of only
previously listed repositories. `src/repos.ts` holds the default repository list.
Both utilities-api repositories remain excluded.

For development, run `npm test` to compile and exercise approval counting,
filters, ticket order, error handling, and unresolved review threads.

Node.js 18.14 or newer is required. An actively supported Node.js release is preferred.
