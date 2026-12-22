import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { scan, type Mode, type Report } from './scanner.js';

const page = await readFile(new URL('./public/index.html', import.meta.url));
const modes = new Set<Mode>(['all', 'review', 'mine', 'ready']);
let state: { running: boolean; logs: string[]; report: Report | null; error: string | null } = { running: false, logs: [], report: null, error: null };
let lastScanOptions: { mode: Mode; login?: string } | null = null;
const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET' && req.url === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(page); }
  if (req.method === 'GET' && (req.url === '/assets/app.js' || req.url === '/assets/app.css')) {
    res.setHeader('Content-Type', req.url.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8');
    try { return res.end(await readFile(new URL(`./public${req.url}`, import.meta.url))); }
    catch { res.writeHead(404); return res.end('Asset not found'); }
  }
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'GET' && req.url === '/api/state') return res.end(JSON.stringify(state));
  if (req.method === 'POST' && req.url === '/api/scan') {
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) { res.writeHead(403); return res.end(JSON.stringify({ error: 'Invalid origin' })); }
    if (state.running) { res.writeHead(409); return res.end(JSON.stringify({ error: 'A scan is already running' })); }
    try {
      let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 4096) throw new Error('Request too large'); }
      let options = JSON.parse(body); let repos: string[] | undefined;
      if (options.refreshListed === true) {
        repos = [...new Set([...(state.report?.groups || []), ...(state.report?.my_groups || [])].flatMap(g => g.pull_requests.map(p => p.repo)))];
        if (!repos.length || !lastScanOptions) throw new Error('Run a full scan with matching PRs before refreshing listed repos.');
        options = lastScanOptions;
      }
      if (!modes.has(options.mode)) throw new Error('Invalid mode');
      if (options.login != null && typeof options.login !== 'string') throw new Error('Invalid login');
      const login = options.login?.trim() || undefined;
      if (login && !/^[a-z\d-]+$/i.test(login)) throw new Error('Invalid GitHub login');
      const selected = { mode: options.mode as Mode, login };
      const logs = repos ? [`Refreshing ${repos.length} repositories from the previous results.\n`] : [];
      state = { running: true, logs, report: null, error: null };
      lastScanOptions = selected;
      res.end(JSON.stringify({ started: true }));
      void scan({ ...selected, repos, resolveViewer: true, includeOwnPrs: true, onResults: report => { state.report = report; }, progress: message => { state.logs.push(message + '\n'); if (state.logs.length > 1000) state.logs.shift(); } })
        .then(report => { state.report = report; lastScanOptions = selected; })
        .catch(error => { state.error = error instanceof Error ? error.message : String(error); })
        .finally(() => { state.running = false; });
    } catch (error) { res.writeHead(400); res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) })); }
    return;
  }
  res.writeHead(404); res.end(JSON.stringify({ error: 'Not found' }));
});
server.listen(Number(process.env.PORT || 3080), '127.0.0.1', () => console.log(`PR Overview: http://127.0.0.1:${(server.address() as {port: number}).port}`));
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
