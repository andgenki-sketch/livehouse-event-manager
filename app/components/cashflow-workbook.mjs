import {calculateCashflow} from './cashflow-model.mjs';

// Input is scoped to one team. Keys distinguish plan and actual.
export const workbookKey=(month,scenario)=>String(month).slice(0,7)+'|'+scenario;
export function resolveCashflowWorkbook(entries,overrides={}){
 const rows=new Map(entries.map(row=>[workbookKey(row.month,row.scenario),{...row}]));
 for(const [key,row] of Object.entries(overrides))rows.set(key,row?{...row}:null);
 for(const key of [...rows.keys()].sort()){
  const row=rows.get(key);
  if(!row)continue;
  const [year,month]=String(row.month).slice(0,7).split('-').map(Number);
  const date=new Date(Date.UTC(year,month-2,1));
  const previous=date.getUTCFullYear()+'-'+String(date.getUTCMonth()+1).padStart(2,'0');
  const priorKey=workbookKey(previous,row.scenario);
  if(rows.has(priorKey))row.opening_balance=calculateCashflow(rows.get(priorKey)).closing;
 }
 return rows;
}
