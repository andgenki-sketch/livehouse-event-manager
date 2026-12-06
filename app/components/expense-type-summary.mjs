/**
 * Ledger expenses are classified by their posted category, not by event_id.
 * Keep older category values readable without rewriting historical entries.
 * Unsupported categories remain in 'other' to avoid inventing a purchase or
 * consumables classification.
 */
export function expenseType(category){
 const value=String(category??'').trim();
 if(value==='外注費')return 'outsourcing';
 if(value==='仕入'||value==='仕入れ')return 'purchase';
 if(value==='消耗品'||value==='消耗品費')return 'consumables';
 return 'other';
}

export function expenseCategoryLabel(category){
 const type=expenseType(category);
 if(type==='purchase')return '仕入れ';
 if(type==='consumables')return '消耗品';
 return String(category??'').trim()||'未分類';
}

/** Sum registered ledger rows exactly once; event_id is intentionally ignored. */
export function expenseTypeSummary(rows=[]){
 const totals={purchase:0,consumables:0,other:0,outsourcing:0,total:0,count:rows.length};
 for(const row of rows){
  const value=Number(row?.amount??0);
  if(!Number.isFinite(value))throw Error('経費台帳に不正な金額が含まれています');
  const type=expenseType(row?.category);
  totals[type]+=value;
  if(type!=='outsourcing')totals.total+=value;
 }
 return totals;
}

/** Event settlements follow event month; separately posted costs follow expense date.
 * Read the original settlement instead of creating duplicate ledger expenses.
 */
export function monthlyOutsourcingSummary({month,events=[],settlements=[],expenses=[]}){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month)))throw Error('対象月を確認してください');
 const eventMap=new Map(events.filter(e=>String(e.event_date||'').slice(0,7)===month).map(e=>[e.id,e]));
 const reports=new Map(settlements.map(row=>[row.event_id,row]));
 const eventRows=[];
 for(const [id,event] of eventMap){
  const report=reports.get(id);
  if(!report)continue;
  if(report.team_id&&event.team_id&&report.team_id!==event.team_id)continue;
  const amount=Number(report.outsourcing_cost||0);
  if(!Number.isFinite(amount))throw Error('収支登録の外注費に不正な金額が含まれています');
  if(amount!==0)eventRows.push({event_id:id,event_date:event.event_date,title:event.title,amount});
 }
 eventRows.sort((a,b)=>String(a.event_date).localeCompare(String(b.event_date))||String(a.event_id).localeCompare(String(b.event_id)));
 const eventTotal=eventRows.reduce((sum,row)=>sum+row.amount,0);
 const ledgerTotal=expenseTypeSummary(expenses.filter(row=>String(row.expense_date||'').slice(0,7)===month)).outsourcing;
 return {eventTotal,ledgerTotal,total:eventTotal+ledgerTotal,eventRows};
}
