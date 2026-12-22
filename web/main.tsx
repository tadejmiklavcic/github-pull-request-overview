import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GitPullRequest, RefreshCw, Search, CheckCheck, MessageSquare, AlertCircle, ExternalLink, ChevronDown, Terminal, LoaderCircle, GitBranch, Inbox } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Progress } from '@/components/ui/progress';
import type { Pull, Report, Mode } from '../src/scanner';

type ScanState = { running: boolean; logs: string[]; report: Report | null; error: string | null };
const views: Record<Mode, string> = { review: 'Needs my review', mine: 'My PRs', all: 'All open PRs', ready: 'Approved PRs' };
const status = (p: Pull) => p.has_changes_requested ? 'changes' : p.has_unresolved_feedback ? 'feedback' : p.has_min_approvals ? 'ready' : 'waiting';
const labels = { changes: 'Changes requested', feedback: 'Waiting for feedback', ready: 'Approved', waiting: 'Awaiting approval' };
const colors = { changes: 'border-rose-200 bg-rose-50 text-rose-700', feedback: 'border-sky-200 bg-sky-50 text-sky-700', ready: 'border-emerald-200 bg-emerald-50 text-emerald-700', waiting: 'border-amber-200 bg-amber-50 text-amber-800' };
const safeUrl = (p: Pull) => /^https:\/\/github\.com\//.test(p.url) ? p.url : '#';

function App() {
  const [state, setState] = useState<ScanState>({ running: false, logs: [], report: null, error: null });
  const [mode, setMode] = useState<Mode>('review');
  const [login, setLogin] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [logOpen, setLogOpen] = useState(false);
  const [updated, setUpdated] = useState<string>('');
  const lastReport = useRef('');
  const logsRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    let disposed = false; let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch('/api/state'); if (!response.ok) throw Error('Cannot read scan status');
        const data: ScanState = await response.json();
        if (disposed) return;
        setState(data);
        const serialized = JSON.stringify(data.report);
        if (data.report && serialized !== lastReport.current) { lastReport.current = serialized; setUpdated(new Date().toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })); }
        setError('');
      } catch (e) { if (!disposed) setError(e instanceof Error ? e.message : 'Connection lost'); }
      finally { if (!disposed) timer = setTimeout(poll, 1200); }
    };
    void poll(); return () => { disposed = true; clearTimeout(timer); };
  }, []);
  useEffect(() => { if (logsRef.current) logsRef.current.scrollTop = logsRef.current.scrollHeight; }, [state.logs]);
  const busy = state.running || submitting;
  const unique = useMemo(() => [...new Map((state.report?.groups || []).flatMap(g => g.pull_requests).map(p => [`${p.repo}#${p.number}`, p])).values()], [state.report]);
  const viewerLogin = state.report?.viewer_login;
  const isMine = (p: Pull) => !!viewerLogin && p.author.toLowerCase() === viewerLogin.toLowerCase();
  const myGroups = state.report?.my_groups || (state.report?.groups || []).map(g => ({ ...g, pull_requests: g.pull_requests.filter(isMine) }));
  const myUnique = [...new Map(myGroups.flatMap(g => g.pull_requests).map(p => [`${p.repo}#${p.number}`, p])).values()];
  const repoCount = new Set([...unique, ...myUnique].map(p => p.repo)).size;
  const counts = { all: unique.length, mine: myUnique.length, waiting: unique.filter(p => status(p) === 'waiting').length, feedback: unique.filter(p => status(p) === 'feedback').length, changes: unique.filter(p => status(p) === 'changes').length, ready: unique.filter(p => status(p) === 'ready').length };
  const groups = (filter === 'mine' ? myGroups : state.report?.groups || []).map(g => ({ ...g, pull_requests: g.pull_requests.filter(p => (filter === 'all' || filter === 'mine' || status(p) === filter) && `${g.ticket} ${p.title} ${p.repo} ${p.author} ${p.number}`.toLowerCase().includes(search.toLowerCase())) })).filter(g => g.pull_requests.length);
  const visibleCount = new Set(groups.flatMap(g => g.pull_requests.map(p => `${p.repo}#${p.number}`))).size;
  const lastProgress = [...state.logs].reverse().map(line => [...line.matchAll(/\[(\d+)\/(\d+)\]/g)].at(-1)).find(Boolean);
  const progress = lastProgress ? Math.round(Number(lastProgress[1]) / Number(lastProgress[2]) * 100) : 0;
  async function start(refreshListed = false) {
    setSubmitting(true); setError(''); setLogOpen(true);
    try {
      const response = await fetch('/api/scan', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify(refreshListed ? { refreshListed:true } : { mode, login }) });
      const result = await response.json(); if (!response.ok) throw Error(result.error);
      lastReport.current = '';
      setUpdated('');
      if (!refreshListed && mode === 'mine') setFilter('mine');
      setState(s => ({ ...s, running:true, error:null, logs:[], report:null }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Cannot start scan'); }
    finally { setSubmitting(false); }
  }
  return <TooltipProvider><div className="min-h-screen">
    <header className="border-b bg-white px-5 sm:px-8">
      <div className="mx-auto flex h-16 max-w-[1500px] items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-zinc-900 text-white"><GitPullRequest size={20}/></div><div><h1 className="text-base font-semibold leading-tight sm:text-lg">Pull Request Overview</h1><p className="text-xs text-muted-foreground">GitHub / Review workspace</p></div></div>
        <Badge variant="outline" className="shrink-0 gap-1.5 font-normal"><GitBranch size={13}/>GitHub</Badge>
      </div>
    </header>
    <main className="mx-auto max-w-[1564px] px-5 pb-12 pt-7 sm:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><h2 className="text-2xl font-semibold">Pull requests</h2><p className="mt-1 text-sm text-muted-foreground">{updated ? `Last updated ${updated}` : 'No scan yet'}</p></div><span className="text-sm text-muted-foreground">{repoCount} repositories in results</span></div>
      <form className="flex flex-wrap items-end gap-3 border-y bg-zinc-50/60 px-4 py-4" onSubmit={e => { e.preventDefault(); void start(); }}>
        <div className="grid w-full gap-2 sm:w-56"><label className="text-sm font-medium" htmlFor="view">View</label><Select value={mode} onValueChange={v => setMode(v as Mode)} disabled={busy}><SelectTrigger id="view" className="bg-white"><SelectValue/></SelectTrigger><SelectContent>{Object.entries(views).map(([v, label]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}</SelectContent></Select></div>
        <div className="grid w-full gap-2 sm:w-56"><label className="text-sm font-medium" htmlFor="login">GitHub login</label><Input id="login" className="bg-white" placeholder="Authenticated user" value={login} onChange={e => setLogin(e.target.value)} disabled={busy}/></div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto"><Button type="submit" disabled={busy}>{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <Search className="mr-2 h-4 w-4"/>}{busy ? 'Scanning repositories' : 'Scan repositories'}</Button>
        <Tooltip><TooltipTrigger asChild><span tabIndex={0}><Button type="button" variant="outline" className="bg-white" disabled={busy || !repoCount} onClick={() => void start(true)}><RefreshCw className="mr-2 h-4 w-4"/>Refresh listed repos</Button></span></TooltipTrigger><TooltipContent>Recheck repositories from the previous results</TooltipContent></Tooltip></div>
      </form>
      <div className="grid grid-cols-2 gap-y-5 border-b py-6 sm:grid-cols-4">
        {[{ label:'Pull requests', value:counts.all, icon:GitPullRequest, color:'text-zinc-600' },{label:'Awaiting approval',value:counts.waiting,icon:CheckCheck,color:'text-amber-700'},{label:'Waiting for feedback',value:counts.feedback,icon:MessageSquare,color:'text-sky-700'},{label:'Changes requested',value:counts.changes,icon:AlertCircle,color:'text-rose-600'}].map(({label,value,icon:Icon,color}) => <div key={label} className="flex items-center gap-3 px-2 sm:px-4"><Icon className={`h-5 w-5 shrink-0 ${color}`}/><div><div className="text-2xl font-semibold tabular-nums">{value}</div><div className="text-xs text-muted-foreground sm:text-sm">{label}</div></div></div>)}
      </div>
      {(error || state.error) && <div role="alert" className="mt-4 flex gap-2 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={18}/>{error || state.error}</div>}
      {(state.running || state.logs.length > 0) && <section className="mt-4 border-b pb-3"><Button type="button" variant="ghost" size="sm" className="w-full justify-between px-0 hover:bg-transparent" onClick={() => setLogOpen(!logOpen)} aria-expanded={logOpen}><span className="flex items-center gap-2"><Terminal size={15}/>{state.running ? `Scanning · ${progress}%` : 'Scan activity'}</span><ChevronDown size={16} className={logOpen?'rotate-180':''}/></Button>{state.running && <Progress value={progress} className="mt-1 h-1"/>}{logOpen && <pre ref={logsRef} className="mt-3 max-h-44 overflow-auto rounded-md bg-zinc-950 p-4 text-xs leading-6 text-zinc-200" aria-live="polite">{state.logs.join('') || 'Starting scan…'}</pre>}</section>}
      <div className="my-5 flex flex-wrap items-center justify-between gap-3"><Tabs value={filter} onValueChange={setFilter}><TabsList className="h-auto flex-wrap justify-start gap-1"><TabsTrigger value="all">All <span className="ml-2 text-xs text-muted-foreground">{counts.all}</span></TabsTrigger><TabsTrigger value="mine" disabled={!viewerLogin}>My PRs <span className="ml-2 text-xs text-muted-foreground">{counts.mine}</span></TabsTrigger><TabsTrigger value="waiting">Awaiting approval</TabsTrigger><TabsTrigger value="feedback">Feedback</TabsTrigger><TabsTrigger value="changes">Changes requested</TabsTrigger><TabsTrigger value="ready">Approved</TabsTrigger></TabsList></Tabs><div className="relative w-full sm:w-72"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground"/><Input className="pl-9" aria-label="Search pull requests" placeholder="Search tickets, repos, titles…" value={search} onChange={e => setSearch(e.target.value)}/></div></div>
      <div className="mb-4 text-sm text-muted-foreground">{visibleCount} pull requests · {groups.length} ticket groups</div>
      {groups.map(group => <section key={group.ticket} className="mb-6">
        <div className="flex items-center gap-2 border-y bg-zinc-50 px-4 py-3"><GitBranch className="h-4 w-4 text-muted-foreground"/><h3 className="text-sm font-semibold">{group.ticket}</h3><span className="ml-auto text-xs text-muted-foreground">{group.pull_requests.length} PRs</span></div>
        <Table><TableHeader><TableRow className="hover:bg-transparent">
          <TableHead className="w-[43%] pl-4">Pull request</TableHead><TableHead>Repository</TableHead><TableHead>Status</TableHead><TableHead>Approvals</TableHead><TableHead className="pr-4">Approvers</TableHead>
        </TableRow></TableHeader><TableBody>{group.pull_requests.map(pr => <TableRow key={`${pr.repo}-${pr.number}`}>
          <TableCell className="min-w-60 pl-4"><a className="group flex items-start gap-2 font-medium hover:text-primary" href={safeUrl(pr)} target="_blank" rel="noopener noreferrer"><GitPullRequest className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"/><span className="break-words">{pr.title}</span><ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100"/></a><p className="ml-6 mt-1 text-xs text-muted-foreground">#{pr.number} · {pr.author}</p></TableCell>
          <TableCell className="text-sm text-muted-foreground">{pr.repo.replace('Preskok/','')}</TableCell>
          <TableCell><Tooltip><TooltipTrigger asChild><Badge variant="outline" className={`whitespace-nowrap font-medium ${colors[status(pr)]}`}>{labels[status(pr)]}</Badge></TooltipTrigger><TooltipContent>{pr.change_request_reviewers?.length ? `Changes requested by ${pr.change_request_reviewers.join(', ')}` : pr.unresolved_feedback_reviewers?.length ? `Unresolved comments by ${pr.unresolved_feedback_reviewers.join(', ')}` : labels[status(pr)]}</TooltipContent></Tooltip></TableCell>
          <TableCell className="tabular-nums"><span className={pr.has_min_approvals?'font-medium text-emerald-700':''}>{pr.approvals}</span><span className="text-muted-foreground"> / {state.report?.minimum_approvals || 2}</span></TableCell>
          <TableCell className="pr-4 text-sm text-muted-foreground">{pr.approving_reviewers.join(', ') || 'None'}</TableCell>
        </TableRow>)}</TableBody></Table>
      </section>)}
      {!groups.length && <div className="flex min-h-64 flex-col items-center justify-center border-y border-dashed py-12 text-center"><Inbox className="mb-4 h-9 w-9 text-zinc-400"/><h3 className="font-medium">{busy ? 'Scanning repositories…' : state.report ? 'No matching pull requests' : 'No pull requests yet'}</h3>{state.report && <Button variant="link" onClick={() => {setSearch('');setFilter('all');}}>Clear filters</Button>}</div>}
      {!!state.report?.errors.length && <details className="mt-5 rounded-md border border-rose-200 p-4 text-sm"><summary className="cursor-pointer font-medium text-rose-700">{state.report.errors.length} repository errors</summary>{state.report.errors.map(e => <p key={e.repo} className="mt-3 break-words text-muted-foreground"><strong>{e.repo}:</strong> {e.error}</p>)}</details>}
    </main>
  </div></TooltipProvider>;
}
createRoot(document.getElementById('root')!).render(<App/>);
