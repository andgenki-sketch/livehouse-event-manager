import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {expenseType,expenseTypeSummary,expenseCategoryLabel,monthlyOutsourcingSummary} from '../app/components/expense-type-summary.mjs';

test('purchase and consumables categories include legacy ledger values',()=>{
 assert.equal(expenseType('仕入'),'purchase');
 assert.equal(expenseType('仕入れ'),'purchase');
 assert.equal(expenseType('消耗品費'),'consumables');
 assert.equal(expenseType('消耗品'),'consumables');
 assert.equal(expenseCategoryLabel('仕入'),'仕入れ');
 assert.equal(expenseCategoryLabel('消耗品費'),'消耗品');
});

test('split by category across events and common store entries without double counting',()=>{
 const rows=[
  {category:'仕入',event_id:'event-1',amount:7000},
  {category:'仕入',event_id:null,amount:3500},
  {category:'消耗品費',event_id:'event-1',amount:1000},
  {category:'消耗品費',event_id:null,amount:1500},
  {category:'広告宣伝費',event_id:'event-2',amount:2000},
  {category:'交通費',event_id:null,amount:500},
  {category:'外注費',event_id:'event-1',amount:8000}
 ];
 assert.deepEqual(expenseTypeSummary(rows),{
  purchase:10500,consumables:2500,other:2500,outsourcing:8000,total:15500,count:7
 });
});

test('unknown or missing historic categories stay in other, not automatically counted as consumables',()=>{
 const actual=expenseTypeSummary([{category:'不明',amount:1200},{amount:100}]);
 assert.equal(actual.other,1300);
 assert.equal(actual.purchase,0);
 assert.equal(actual.consumables,0);
 assert.equal(actual.total,1300);
 assert.equal(expenseCategoryLabel(null),'未分類');
});

test('zero and blank ledger totals remain zero',()=>{
 assert.deepEqual(expenseTypeSummary([]),{purchase:0,consumables:0,other:0,outsourcing:0,total:0,count:0});
 assert.throws(()=>expenseTypeSummary([{category:'仕入',amount:'not an amount'}]),/不正な金額/);
});

test('expense view renders purchase/consumables headings and retains event associations',()=>{
 const page=readFileSync(new URL('../app/page.js',import.meta.url),'utf8');
 const i=page.indexOf('function ExpenseView('),j=page.indexOf('function MyPage(',i);
 assert.ok(i>=0&&j>i);
 const view=page.slice(i,j);
 assert.match(view,/breakdown=expenseTypeSummary\(rows\)/);
 assert.match(view,/<small>仕入れ<\/small>/);
 assert.match(view,/<small>消耗品<\/small>/);
 assert.match(view,/<small>その他経費<\/small>/);
 assert.doesNotMatch(view,/<small>イベント経費<\/small>/);
 assert.doesNotMatch(view,/<small>店舗共通経費<\/small>/);
 assert.match(view,/x\.event_id\?\(em\.get/);
});

test('monthly outside costs include event settlements and distinct ledger costs once',()=>{
 const events=[{id:'a',event_date:'2026-11-01',team_id:'one'},{id:'b',event_date:'2026-11-01',team_id:'one'},{id:'c',event_date:'2026-12-01',team_id:'one'}];
 const settlements=[{event_id:'a',team_id:'one',outsourcing_cost:11000},{event_id:'a',team_id:'one',outsourcing_cost:11000},{event_id:'b',team_id:'one',outsourcing_cost:'16500'},{event_id:'c',team_id:'one',outsourcing_cost:99999}];
 const expenses=[{expense_date:'2026-11-03',category:'外注費',event_id:'a',amount:3000},{expense_date:'2026-11-05',category:'外注費',amount:2000},{expense_date:'2026-11-01',category:'仕入',amount:5000},{expense_date:'2026-12-01',category:'外注費',amount:90000}];
 const result=monthlyOutsourcingSummary({month:'2026-11',events,settlements,expenses});
 assert.equal(result.eventTotal,27500);
 assert.equal(result.ledgerTotal,5000);
 assert.equal(result.total,32500);
 assert.equal(result.eventRows.length,2);
 assert.equal(expenseTypeSummary(expenses.slice(0,3)).total,5000);
});
test('editing, clearing or removing source report immediately changes outside totals',()=>{
 const events=[{id:'a',event_date:'2026-11-30'}];
 const calc=settlements=>monthlyOutsourcingSummary({month:'2026-11',events,settlements}).total;
 assert.equal(calc([{event_id:'a',outsourcing_cost:10000}]),10000);
 assert.equal(calc([{event_id:'a',outsourcing_cost:15000}]),15000);
 assert.equal(calc([{event_id:'a',outsourcing_cost:0}]),0);
 assert.equal(calc([]),0);
});
test('event month determines the source month and rejects mismatched team or orphan reports',()=>{
 const settlements=[{event_id:'a',team_id:'one',outsourcing_cost:11000},{event_id:'orphan',outsourcing_cost:9999},{event_id:'b',team_id:'other',outsourcing_cost:9999}];
 const events=[{id:'a',team_id:'one',event_date:'2026-12-01'},{id:'b',team_id:'one',event_date:'2026-12-01'}];
 assert.equal(monthlyOutsourcingSummary({month:'2026-11',events,settlements}).total,0);
 assert.equal(monthlyOutsourcingSummary({month:'2026-12',events,settlements}).total,11000);
 assert.equal(monthlyOutsourcingSummary({month:'2027-01',events,settlements}).total,0);
 assert.throws(()=>monthlyOutsourcingSummary({month:'bad'}),/対象月/);
});
