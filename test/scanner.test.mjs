import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scan, reviewStates, tickets, unresolvedFeedback } from '../dist/scanner.js';

test('comments preserve approvals and requested changes; dismissal removes approval', () => {
  const states = reviewStates([
    {user:{login:'Ana'},state:'APPROVED'}, {user:{login:'ana'},state:'COMMENTED'},
    {user:{login:'Ben'},state:'CHANGES_REQUESTED'}, {user:{login:'Ben'},state:'COMMENTED'},
    {user:{login:'Cara'},state:'APPROVED'}, {user:{login:'Cara'},state:'DISMISSED'},
  ]);
  assert.equal(states.get('ana').state,'APPROVED');
  assert.equal(states.get('ben').state,'CHANGES_REQUESTED');
  assert.equal(states.get('cara').state,'DISMISSED');
});
test('tickets are deduplicated and sorted hotfix, bugfix, feature', () => {
  assert.deepEqual(tickets('[CM-2][F] [DI-1][h]','[CM-2][F] [LK-3][B]'),['[DI-1][H]','[LK-3][B]','[CM-2][F]']);
});
function client() {
  return {
    async get(){return {login:'me'};},
    async pages(path){
      if(path.endsWith('/pulls'))return [1,2,3].map(number=>({number,title:'[DI-1][F] Test',body:'',html_url:'https://github.com/x/y/pull/'+number,user:{login:number===3?'other':'me'},state:'open',head:{ref:'feature'}}));
      if(path.endsWith('/commits'))return [];
      const number=Number(path.split('/').at(-2));
      return number===2 ? [{user:{login:'a'},state:'APPROVED'},{user:{login:'a'},state:'COMMENTED'},{user:{login:'b'},state:'APPROVED'}] : [{user:{login:'me'},state:'COMMENTED'}];
    },
    async graphql(){return {repository:{pullRequest:{reviewThreads:{nodes:[],pageInfo:{hasNextPage:false,endCursor:null}}}}};}
  };
}
test('my pending PRs exclude other authors and two approvals',async()=>{
  const report=await scan({repos:['x/y'],mode:'mine'},client());
  assert.deepEqual(report.groups[0].pull_requests.map(p=>p.number),[1]);
});
test('needs my review keeps commented-only PRs and excludes two approvals',async()=>{
  const report=await scan({repos:['x/y'],mode:'review'},client());
  assert.deepEqual(report.groups[0].pull_requests.map(p=>p.number),[1,3]);
});
test('unresolved feedback paginates comments and ignores resolved threads',async()=>{
  let calls=0;
  const mock={async graphql(){calls++;return calls===1?{repository:{pullRequest:{reviewThreads:{nodes:[{id:'one',isResolved:true,comments:{nodes:[{author:{login:'me'}}]}},{id:'two',isResolved:false,comments:{nodes:[],pageInfo:{hasNextPage:true,endCursor:'next'}}}],pageInfo:{hasNextPage:false}}}}}:{node:{comments:{nodes:[{author:{login:'ME'}}],pageInfo:{hasNextPage:false}}}};}};
  assert.deepEqual(await unresolvedFeedback(mock,'x/y',1,'me'),['me']);assert.equal(calls,2);
});
test('repository failures are reported without losing other repo results',async()=>{
  const mock=client(), original=mock.pages;
  mock.pages=async path=>{if(path.includes('bad/repo'))throw Error('Missing repo');return original(path);};
  const report=await scan({repos:['bad/repo','x/y'],mode:'mine'},mock);
  assert.equal(report.errors.length,1);assert.equal(report.groups.length,1);
});

test('publishes the first PR before the next PR or repository finishes', async () => {
  let releaseSecond;
  let signalBlocked;
  const secondGate = new Promise(resolve => { releaseSecond = resolve; });
  const blocked = new Promise(resolve => { signalBlocked = resolve; });
  const snapshots = [];
  const mock = client();
  const original = mock.pages;
  mock.pages = async path => {
    if (path === '/repos/x/y/pulls/3/commits') { signalBlocked(); await secondGate; }
    return original(path);
  };
  let finished = false;
  const pending = scan({ repos: ['x/y','x/z'], mode:'review', onResults: report => snapshots.push(report) }, mock)
    .finally(() => { finished = true; });
  try {
    await blocked;
    assert.equal(finished, false);
    assert.equal(snapshots[0].groups.length, 0);
    const first = snapshots.at(-1);
    assert.deepEqual(first.groups[0].pull_requests.map(p => p.number), [1]);
    releaseSecond();
    const report = await pending;
    assert.equal(report.groups[0].pull_requests.length, 4);
    assert.deepEqual(first.groups[0].pull_requests.map(p => p.number), [1], 'published snapshots must not change later');
    assert.deepEqual(snapshots.at(-1), report);
  } finally { releaseSecond(); await pending; }
});

test('publishes repository errors immediately and keeps earlier PRs', async () => {
  const snapshots = [];
  const mock = client();
  const original = mock.pages;
  mock.pages = async path => {
    if (path.includes('/bad/repo/')) throw Error('Missing repo');
    return original(path);
  };
  const report = await scan({ repos:['x/y','bad/repo'], mode:'mine', onResults: report => snapshots.push(report) }, mock);
  assert.equal(snapshots.at(-1).errors[0].repo, 'bad/repo');
  assert.equal(snapshots.at(-1).groups[0].pull_requests[0].number, 1);
  assert.deepEqual(snapshots.at(-1), report);
});

test('keeps already published PRs if a later PR in the same repository fails', async () => {
  const mock = client();
  const original = mock.pages;
  mock.pages = async path => {
    if (path.endsWith('/3/commits')) throw Error('Cannot fetch commits');
    return original(path);
  };
  const snapshots = [];
  const report = await scan({ repos:['x/y'], mode:'review', onResults: report => snapshots.push(report) }, mock);
  assert.deepEqual(report.groups[0].pull_requests.map(p => p.number), [1]);
  assert.equal(report.errors.length, 1);
  assert.deepEqual(snapshots.at(-1), report);
});

test('web scans include the authenticated viewer in progressive results for every view', async () => {
  for (const mode of ['all','ready','review','mine']) {
    const snapshots = [];
    const report = await scan({repos:['x/y'],mode,resolveViewer:true,onResults: r => snapshots.push(r)},client());
    assert.equal(report.viewer_login,'me');
    assert.ok(snapshots.every(r => r.viewer_login === 'me'));
    if (mode === 'all') assert.deepEqual(report.groups[0].pull_requests.map(p=>p.number),[1,2,3]);
  }
});

test('explicit scan login stays attached to the report without an extra user lookup', async () => {
  const mock=client();
  mock.get=async()=>{throw Error('Should use supplied login');};
  const report=await scan({repos:['x/y'],mode:'all',login:'OtherUser',resolveViewer:true},mock);
  assert.equal(report.viewer_login,'OtherUser');
  assert.equal(report.groups[0].pull_requests.length,3);
});

test('My PRs includes approved and pending own PRs under one ticket during a review scan', async () => {
  const snapshots=[];
  const report=await scan({repos:['x/y','x/z'],mode:'review',includeOwnPrs:true,onResults:r=>snapshots.push(r)},client());
  assert.deepEqual(report.groups[0].pull_requests.map(p=>p.number),[1,3,1,3]);
  assert.equal(report.my_groups.length,1);
  assert.equal(report.my_groups[0].ticket,'[DI-1][F]');
  assert.deepEqual(report.my_groups[0].pull_requests.map(p=>[p.repo,p.number,p.approvals]),[
    ['x/y',1,0],['x/y',2,2],['x/z',1,0],['x/z',2,2],
  ]);
  assert.ok(report.my_groups[0].pull_requests.every(p=>p.author==='me'));
  assert.ok(snapshots.some(r=>r.my_groups?.some(g=>g.pull_requests.some(p=>p.number===2))));
});

test('My PRs web scan includes approved PRs while pending-only CLI mode is unchanged', async () => {
  const web=await scan({repos:['x/y'],mode:'mine',includeOwnPrs:true},client());
  assert.deepEqual(web.groups[0].pull_requests.map(p=>p.number),[1,2]);
  assert.deepEqual(web.my_groups,web.groups);
  const cli=await scan({repos:['x/y'],mode:'mine'},client());
  assert.deepEqual(cli.groups[0].pull_requests.map(p=>p.number),[1]);
  assert.equal(cli.my_groups,undefined);
});

test('approved own PRs remain available when the review list is empty', async () => {
  const mock=client();
  const original=mock.pages;
  mock.pages=async path=>path.endsWith('/pulls')?(await original(path)).filter(p=>p.number===2):original(path);
  const report=await scan({repos:['x/y'],mode:'review',includeOwnPrs:true},mock);
  assert.deepEqual(report.groups,[]);
  assert.equal(report.my_groups[0].pull_requests[0].approvals,2);
  assert.equal(report.my_groups[0].pull_requests[0].repo,'x/y');
});
