import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DEFAULT_REPOS } from './repos.js';

const exec = promisify(execFile);
export type Mode = 'all' | 'review' | 'mine' | 'ready';
export interface Options {
  repos?: string[]; state?: 'open' | 'closed' | 'all'; minApprovals?: number;
  mode?: Mode; login?: string; noGh?: boolean; failFast?: boolean;
  progress?: (message: string) => void;
  onResults?: (report: Report) => void;
  resolveViewer?: boolean;
  includeOwnPrs?: boolean;
}
interface Review { id?: number; user: { login: string } | null; state: string }
interface RawPull { number: number; title: string; body: string | null; html_url: string; user: { login: string }; state: string; head: { ref: string } }
interface Commit { commit: { message: string } }
interface Connection<T> { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }
interface Comment { author: { login: string } | null }
interface Thread { id: string; isResolved: boolean; comments: Connection<Comment> }
export interface Pull {
  repo: string; number: number; title: string; url: string; author: string; state: string; branch: string;
  approvals: number; has_min_approvals: boolean; has_changes_requested: boolean; has_unresolved_feedback: boolean;
  approving_reviewers: string[]; change_request_reviewers: string[]; reviewers: string[]; unresolved_feedback_reviewers: string[];
}
export interface TicketGroup { ticket: string; pull_requests: Pull[] }
export interface Report { minimum_approvals: number; viewer_login?: string; errors: { repo: string; error: string }[]; groups: TicketGroup[]; my_groups?: TicketGroup[] }
export interface Client {
  get<T>(path: string, params?: Record<string, string | number>): Promise<T>;
  pages<T>(path: string, params?: Record<string, string | number>): Promise<T[]>;
  graphql<T>(query: string, variables: Record<string, unknown>): Promise<T>;
}
export class GitHubClient implements Client {
  private constructor(private useGh: boolean, private token?: string) {}
  static async create(noGh = false): Promise<GitHubClient> {
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    let useGh = false;
    if (!noGh) { try { await exec('gh', ['--version']); useGh = true; } catch {} }
    if (!useGh && !token) throw new Error('Run gh auth login or set GITHUB_TOKEN.');
    return new GitHubClient(useGh, token);
  }
  private async request<T>(path: string, payload?: object): Promise<T> {
    if (this.useGh) {
      if (payload) throw new Error('Use graphql() for POST requests.');
      const args = ['api', '--method', 'GET', path];
      const result = await exec('gh', args, { maxBuffer: 32 * 1024 * 1024, timeout: 120000 });
      return JSON.parse(result.stdout) as T;
    }
    const response = await fetch(`https://api.github.com${path}`, {
      method: payload ? 'POST' : 'GET', signal: AbortSignal.timeout(120000),
      headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (!response.ok) throw new Error(`GitHub ${response.status}: ${await response.text()}`);
    return await response.json() as T;
  }
  get<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
    const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    return this.request<T>(`${path}${query.toString() ? `?${query}` : ''}`);
  }
  async pages<T>(path: string, params: Record<string, string | number> = {}): Promise<T[]> {
    const results: T[] = [];
    for (let page = 1; ; page++) {
      const chunk = await this.get<T[]>(path, { ...params, per_page: 100, page });
      if (!Array.isArray(chunk)) throw new Error(`Expected list from ${path}`);
      results.push(...chunk); if (chunk.length < 100) return results;
    }
  }
  async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    let response: { data?: T; errors?: { message: string }[] };
    if (this.useGh) {
      const args = ['api', 'graphql', '-f', `query=${query}`];
      for (const [key, value] of Object.entries(variables)) if (value != null) args.push(typeof value === 'number' ? '-F' : '-f', `${key}=${value}`);
      const result = await exec('gh', args, { maxBuffer: 32 * 1024 * 1024, timeout: 120000 });
      response = JSON.parse(result.stdout);
    } else response = await this.request('/graphql', { query, variables });
    if (response.errors?.length || !response.data) throw new Error(response.errors?.map(e => e.message).join('; ') || 'Missing GraphQL data');
    return response.data;
  }
}
export function normalizeRepo(value: string): string {
  const repo = value.trim().replace(/^git@github\.com:/, '').replace(/^https?:\/\/github\.com\//, '').replace(/\/+$/, '').replace(/\.git$/, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`Invalid GitHub repository: ${value}`);
  return repo;
}
export function tickets(...texts: string[]): string[] {
  return [...new Set(texts.flatMap(text => [...text.matchAll(/\[(DI|CM|VIV|ABMAT|AB|BRIEFD|LK)-(\d+)\]\[([FHB])\]/gi)].map(m => `[${m[1].toUpperCase()}-${Number(m[2])}][${m[3].toUpperCase()}]`)))].sort(ticketSort);
}
function ticketSort(a: string, b: string): number {
  const parse = (s: string) => /^\[([A-Z]+)-(\d+)\]\[([HBF])\]$/.exec(s);
  const x = parse(a), y = parse(b); if (!x || !y) return x ? -1 : y ? 1 : a.localeCompare(b);
  return 'HBF'.indexOf(x[3]) - 'HBF'.indexOf(y[3]) || x[1].localeCompare(y[1]) || Number(x[2]) - Number(y[2]);
}
export function reviewStates(reviews: Review[]): Map<string, { login: string; state: string }> {
  const states = new Map<string, { login: string; state: string }>();
  for (const review of reviews) {
    const login = review.user?.login; if (!login || review.state === 'PENDING') continue;
    const key = login.toLowerCase(), previous = states.get(key);
    if (review.state === 'COMMENTED' && previous && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(previous.state)) continue;
    states.set(key, { login, state: review.state });
  }
  return states;
}
export function matches(pull: Pull, mode: Mode, login: string, minimum: number): boolean {
  if (mode === 'ready') return pull.approvals >= minimum;
  if (mode === 'mine') return pull.approvals < minimum && pull.author.toLowerCase() === login.toLowerCase();
  if (mode === 'review') return pull.approvals < minimum && ![...pull.approving_reviewers, ...pull.change_request_reviewers].some(name => name.toLowerCase() === login.toLowerCase());
  return true;
}
export async function unresolvedFeedback(client: Client, repo: string, number: number, login: string): Promise<string[]> {
  const [owner, name] = repo.split('/'); let cursor: string | null = null; let found = false;
  const contains = (comments: Comment[]) => comments.some(c => c.author?.login.toLowerCase() === login.toLowerCase());
  do {
    const data: { repository: { pullRequest: { reviewThreads: Connection<Thread> } } | null } = await client.graphql(`query($owner:String!,$name:String!,$number:Int!,$cursor:String){repository(owner:$owner,name:$name){pullRequest(number:$number){reviewThreads(first:100,after:$cursor){pageInfo{hasNextPage endCursor} nodes{id isResolved comments(first:100){pageInfo{hasNextPage endCursor} nodes{author{login}}}}}}}}`, { owner, name, number, cursor });
    const threads = data.repository?.pullRequest?.reviewThreads;
    if (!threads) throw new Error(`Cannot read review threads for ${repo}#${number}`);
    for (const thread of threads.nodes) {
      if (thread.isResolved) continue;
      let comments = thread.comments;
      if (contains(comments.nodes)) found = true;
      while (!found && comments.pageInfo.hasNextPage) {
        const more: { node: { comments: Connection<Comment> } } = await client.graphql(`query($id:ID!,$cursor:String){node(id:$id){... on PullRequestReviewThread{comments(first:100,after:$cursor){pageInfo{hasNextPage endCursor} nodes{author{login}}}}}}`, { id: thread.id, cursor: comments.pageInfo.endCursor });
        comments = more.node.comments; if (contains(comments.nodes)) found = true;
      }
      if (found) return [login];
    }
    cursor = threads.pageInfo.hasNextPage ? threads.pageInfo.endCursor : null;
  } while (cursor);
  return [];
}
export async function scan(options: Options = {}, suppliedClient?: Client): Promise<Report> {
  const client = suppliedClient || await GitHubClient.create(options.noGh);
  const mode = options.mode || 'all', minimum = options.minApprovals ?? 2, log = options.progress || (() => {});
  let login = options.login || '';
  if ((mode === 'mine' || mode === 'review' || options.resolveViewer || options.includeOwnPrs) && !login) login = (await client.get<{ login: string }>('/user')).login;
  if ((mode === 'mine' || mode === 'review' || options.resolveViewer || options.includeOwnPrs) && !login) throw new Error('Cannot determine GitHub login.');
  const repos = [...new Set((options.repos?.length ? options.repos : DEFAULT_REPOS).map(normalizeRepo))];
  const report: Report = { minimum_approvals: minimum, groups: [], errors: [] };
  const groups = new Map<string, Pull[]>(); log(`Loaded ${repos.length} repositories.`);
  const myGroups = new Map<string, Pull[]>();
  const sortedGroups = (source: Map<string, Pull[]>): TicketGroup[] => [...source]
    .sort(([a], [b]) => ticketSort(a, b))
    .map(([ticket, pulls]) => ({ ticket, pull_requests: [...pulls].sort((a, b) => a.repo.localeCompare(b.repo) || a.number - b.number) }));
  const snapshot = (): Report => ({
    minimum_approvals: minimum,
    ...(login ? { viewer_login: login } : {}),
    errors: report.errors.map(error => ({ ...error })),
    groups: sortedGroups(groups),
    ...(options.includeOwnPrs ? { my_groups: sortedGroups(myGroups) } : {}),
  });
  options.onResults?.(snapshot());
  for (const [index, repo] of repos.entries()) {
    log(`[${index + 1}/${repos.length}] scanning ${repo}...`);
    try {
      const pulls = await client.pages<RawPull>(`/repos/${repo}/pulls`, { state: options.state || 'open' });
      let matchingCount = 0;
      for (const raw of pulls) {
        const own = raw.user.login.toLowerCase() === login.toLowerCase();
        if (mode === 'mine' && !own) continue;
        const states = [...reviewStates(await client.pages<Review>(`/repos/${repo}/pulls/${raw.number}/reviews`)).values()];
        const approvers = states.filter(s => s.state === 'APPROVED').map(s => s.login).sort();
        const changes = states.filter(s => s.state === 'CHANGES_REQUESTED').map(s => s.login).sort();
        const pull: Pull = { repo, number: raw.number, title: raw.title, url: raw.html_url, author: raw.user.login, state: raw.state, branch: raw.head.ref,
          approvals: approvers.length, has_min_approvals: approvers.length >= minimum, has_changes_requested: !!changes.length,
          has_unresolved_feedback: false, approving_reviewers: approvers, change_request_reviewers: changes,
          reviewers: states.map(s => s.login).sort(), unresolved_feedback_reviewers: [] };
        const includeMine = options.includeOwnPrs && own;
        const includeMain = matches(pull, mode, login, minimum) || (mode === 'mine' && includeMine);
        if (!includeMain && !includeMine) continue;
        if (mode === 'review') {
          pull.unresolved_feedback_reviewers = await unresolvedFeedback(client, repo, raw.number, login);
          pull.has_unresolved_feedback = !!pull.unresolved_feedback_reviewers.length;
        }
        const commits = await client.pages<Commit>(`/repos/${repo}/pulls/${raw.number}/commits`);
        const foundTickets = tickets(raw.title, raw.body || '', raw.head.ref, ...commits.map(c => c.commit.message));
        for (const ticket of foundTickets.length ? foundTickets : ['NO-TICKET']) {
          if (includeMain) {
            const group = groups.get(ticket) || []; group.push(pull); groups.set(ticket, group);
          }
          if (includeMine) {
            const group = myGroups.get(ticket) || []; group.push(pull); myGroups.set(ticket, group);
          }
        }
        if (includeMain) matchingCount++;
        options.onResults?.(snapshot());
      }
      log(`[${index + 1}/${repos.length}] done ${repo}: ${matchingCount} matching PRs.`);
    } catch (error) {
      if (options.failFast) throw error;
      const message = error instanceof Error ? error.message : String(error);
      report.errors.push({ repo, error: message }); log(`Error ${repo}: ${message}`);
      options.onResults?.(snapshot());
    }
  }
  const result = snapshot();
  log(`Finished: ${result.groups.length} groups, ${result.errors.length} repository errors.`);
  return result;
}
