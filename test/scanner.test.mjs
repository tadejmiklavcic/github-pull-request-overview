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
