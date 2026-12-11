import { parseArgs } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { scan, normalizeRepo, type Mode } from './scanner.js';
import { render } from './render.js';

try {
  const { values: v, positionals } = parseArgs({ allowPositionals: true, options: {
    'repos-file': { type: 'string' }, state: { type: 'string', default: 'open' },
    'min-approvals': { type: 'string', default: '2' }, 'only-ready': { type: 'boolean' },
    'needs-my-review': { type: 'boolean' }, reviewer: { type: 'string' },
    'my-prs-pending-approval': { type: 'boolean' }, author: { type: 'string' },
    quiet: { type: 'boolean' }, 'fail-fast': { type: 'boolean' }, 'no-gh': { type: 'boolean' },
    format: { type: 'string', default: 'markdown' }, output: { type: 'string' }, help: { type: 'boolean', short: 'h' },
  } });
  if (v.help) {
    console.log(`Usage: ./viewPr.sh [owner/repo ...] [options]
  --needs-my-review              PRs below the approval threshold you have not approved/requested changes on
  --my-prs-pending-approval      Your PRs below the approval threshold
  --only-ready                  PRs meeting the approval threshold
  --reviewer LOGIN / --author LOGIN   Override the authenticated login
  --min-approvals NUMBER         Default: 2
  --state open|closed|all        Default: open
  --repos-file FILE             Plain text, JSON array, or composer repositories
  --format markdown|json|html    Default: markdown
  --output FILE                 Overwrite the output file
  --quiet --fail-fast --no-gh`);
  } else {
    const enabled = [v['only-ready'], v['needs-my-review'], v['my-prs-pending-approval']].filter(Boolean);
    if (enabled.length > 1) throw new Error('Choose only one PR filter.');
    if (!['open', 'closed', 'all'].includes(v.state!)) throw new Error('Invalid state.');
    if (!['markdown', 'json', 'html'].includes(v.format!)) throw new Error('Invalid output format.');
    const minimum = Number(v['min-approvals']); if (!Number.isInteger(minimum) || minimum < 1) throw new Error('min-approvals must be a positive integer.');
    const repos = [...positionals];
    if (v['repos-file']) {
      const content = await readFile(v['repos-file'], 'utf8');
      let sources: string[];
      if (/^[\s]*[\[{]/.test(content)) {
        const payload = JSON.parse(content);
        sources = Array.isArray(payload) ? payload : (payload.repositories || []).filter((r: {type: string}) => r.type === 'git').map((r: {url: string}) => r.url);
      } else sources = content.split('\n').map(line => line.split('#')[0].trim()).filter(Boolean);
      repos.push(...sources.filter(s => typeof s === 'string' && !s.includes('bitbucket.org')).map(normalizeRepo));
    }
    const mode: Mode = v['needs-my-review'] ? 'review' : v['my-prs-pending-approval'] ? 'mine' : v['only-ready'] ? 'ready' : 'all';
    const report = await scan({ repos, mode, login: mode === 'mine' ? v.author : v.reviewer, state: v.state as 'open', minApprovals: minimum,
      noGh: v['no-gh'], failFast: v['fail-fast'], progress: v.quiet ? undefined : message => console.error(message) });
    const output = render(report, v.format!);
    if (v.output) await writeFile(v.output, output + '\n'); else console.log(output);
  }
} catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
