'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {CASHFLOW_KEYS,calculateCashflow,cashflowMonthList,cashflowYearStart,validateCashflowEntry,prepareCashflowMonthSave,yen} from './cashflow-model.mjs';
import {CASHFLOW_SHEET_ROWS,cashflowSheetValue,cashflowSheetAnnualValue,cashflowCellToYen,cashflowYenToInput,cashflowYenToDisplay} from './cashflow-sheet-layout.mjs';
import {fetchCashflowLinkedReferences,previousCashflowMonth,salesAllocation,payrollPaymentSuggestion} from './cashflow-linked-actuals.mjs';

import {resolveCashflowWorkbook} from './cashflow-workbook.mjs';

const currentJapanMonth=()=>{
 const p=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit'}).formatToParts(new Date());
 return p.find(x=>x.type==='year').value+'-'+p.find(x=>x.type==='month').value;
};
const previousMonth=month=>{
 const [year,m]=month.split('-').map(Number);
 const d=new Date(Date.UTC(year,m-2,1));
 return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0');
};
const monetaryFields=['opening_balance',...CASHFLOW_KEYS,'reported_closing_balance'];
const formFields=[...monetaryFields,'source_note','evidence_note','management_note',
 'discussion_topic','discussion_decision','discussion_assignee','discussion_deadline'];
const fromRow=(row,unit)=>({
 opening_balance:cashflowYenToInput(row?.opening_balance,unit),
 ...Object.fromEntries(CASHFLOW_KEYS.map(key=>[key,cashflowYenToInput(row?.[key],unit)])),
 reported_closing_balance:cashflowYenToInput(row?.reported_closing_balance,unit),
 source_note:row?.source_note||'',evidence_note:row?.evidence_note||'',management_note:row?.management_note||'',
 discussion_topic:row?.discussion_topic||'',discussion_decision:row?.discussion_decision||'',
 discussion_assignee:row?.discussion_assignee||'',
 discussion_deadline:row?.discussion_deadline?String(row.discussion_deadline).slice(0,10):''
});
const toRow=(form,month,scenario,unit)=>({
 month,scenario,
 opening_balance:cashflowCellToYen(form.opening_balance,unit,{signed:true}),
 ...Object.fromEntries(CASHFLOW_KEYS.map(key=>[key,cashflowCellToYen(form[key],unit)])),
 reported_closing_balance:cashflowCellToYen(form.reported_closing_balance,unit,{signed:true})
});
const convertForm=(form,from,to)=>from===to?{...form}:({...form,...Object.fromEntries(monetaryFields.map(key=>[key,
 cashflowYenToInput(cashflowCellToYen(form[key],from,{signed:key==='opening_balance'||key==='reported_closing_balance'}),to)]))});
const labelMonth=date=>date.slice(0,4)+'年'+Number(date.slice(5))+'月';
const formatCell=(value,unit,difference=false)=>{
 if(value===null||value===undefined)return '—';
 if(value<0)return '('+cashflowYenToDisplay(Math.abs(value),unit)+')';
 const output=cashflowYenToDisplay(value,unit);
 return difference&&value>0?'+'+output:output;
};
const keyOf=(month,scenario)=>month+'|'+scenario;

const expenseCashflowFields=new Map([
 ['仕入','purchase_cost'],['仕入れ','purchase_cost'],['交通費','transportation'],
 ['交際費','entertainment'],['広告宣伝費','advertising'],['通信費','communications'],
 ['家賃','rent'],['光熱費','utilities'],['税金','taxes'],['法定福利費','statutory_benefits'],
 ['外注費','outsourcing']
]);
const paidExpenseTotals=rows=>{
 const amounts=new Map();let skipped=0;
 for(const row of rows){
  if(!['現金','振込','PayPay'].includes(row.payment_method)){skipped++;continue;}
  const value=Number(row.amount);
  if(row.amount==null||!Number.isSafeInteger(value)||value<0)throw Error('経費台帳の金額を確認してください。');
  const key=expenseCashflowFields.get(String(row.category||'').trim())||'other_operating';
  const sum=(amounts.get(key)||0)+value;
  if(!Number.isSafeInteger(sum))throw Error('経費の合計金額が大きすぎます。');
  amounts.set(key,sum);
 }
 return {amounts:Object.fromEntries(amounts),skipped};
};

export default function CashflowSpreadsheet({client,team}){
 const [month,setMonth]=useState(currentJapanMonth);
 const [view,setView]=useState('plan');
 const [unit,setUnit]=useState('man');
 const [layout,setLayout]=useState('year');
 const [entries,setEntries]=useState([]);
 const [linked,setLinked]=useState({sales:{},payroll:{}});
 const [linkedError,setLinkedError]=useState('');
 const [payMonthMode,setPayMonthMode]=useState('previous');
 const [cashlessSplit,setCashlessSplit]=useState('');
 const sheetRef=useRef(null);
 const requestSeq=useRef(0);
 const [form,setForm]=useState({});
 const [drafts,setDrafts]=useState({});
 const [showDetails,setShowDetails]=useState(false);
 const [expensePreview,setExpensePreview]=useState(null);
 const [expenseBusy,setExpenseBusy]=useState(false);
 const [expenseError,setExpenseError]=useState('');
 const pendingUnitForm=useRef(null);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const [message,setMessage]=useState('');
 const owner=team?.role==='owner',canView=owner||team?.role==='member',fiscalYear=cashflowYearStart(month);
 const months=useMemo(()=>cashflowMonthList(fiscalYear),[fiscalYear]);
 const visibleMonths=layout==='month'?[month]:months;
 const records=useMemo(()=>new Map(entries.map(row=>[keyOf(String(row.month).slice(0,7),row.scenario),row])),[entries]);
 const record=(m,scenario)=>records.get(keyOf(m,scenario))||null;
 const active=view==='difference'?null:record(month,view);
 const priorMonthRow=view==='difference'?null:record(previousMonth(month),view);
 const autoCarry=!!priorMonthRow;
 const carryCandidate=autoCarry?calculateCashflow(priorMonthRow).closing:null;
 const originalBase=useMemo(()=>fromRow(active,unit),[active?.id,active?.updated_at,active?.opening_balance,month,view,unit]);
 const formBase=useMemo(()=>({
  ...originalBase,
  ...(autoCarry?{opening_balance:cashflowYenToInput(carryCandidate,unit)}:{})
 }),[originalBase,carryCandidate,autoCarry,unit]);
 useEffect(()=>{
  const draft=drafts[keyOf(month,view)];
  setForm(pendingUnitForm.current||(draft?convertForm(draft.form,draft.unit,unit):formBase));
  pendingUnitForm.current=null;
 },[formBase]);
 const dirty=view!=='difference'&&formFields.some(key=>String(form[key]??'')!==String(originalBase[key]??''));
 const monetaryDirty=view!=='difference'&&monetaryFields.some(key=>String(form[key]??'')!==String(originalBase[key]??''));
 const parsed=useMemo(()=>{
  if(view==='difference')return {row:null,error:null};
  try{
   const input=toRow(form,month,view,unit);
   validateCashflowEntry(input);
   return {row:{...active,...input,month:month+'-01',scenario:view,status:'draft'},error:null};
  }catch(e){return {row:null,error:e?.message||'金額の入力を確認してください'}}
 },[form,month,view,unit,active]);
 const hasChanges=dirty||Object.keys(drafts).length>0;
 const workbook=useMemo(()=>{
  const overrides={};
  for(const [key,draft] of Object.entries(drafts)){
   const [m,s]=key.split('|');
   try{overrides[key]={...record(m,s),...toRow(draft.form,m,s,draft.unit),month:m+'-01',scenario:s};}
   catch{overrides[key]=null;}
  }
  if(view!=='difference'&&dirty)overrides[keyOf(month,view)]=parsed.row;
  return resolveCashflowWorkbook(entries,overrides);
 },[entries,drafts,month,view,dirty,parsed]);
 const getRow=(m,scenario)=>workbook.get(keyOf(m,scenario))||null;
 const chosen=getRow(month,view);
 const rowsByMonth=Object.fromEntries(months.map(m=>[m,getRow(m,view)]));
 const selectedPlan=getRow(month,'plan'),selectedActual=getRow(month,'actual');
 const currentTotals=calculateCashflow(chosen);
 const studioTotal=cashflowSheetValue(chosen,'studio_sales_total');
 const difference=calculateCashflow(selectedActual).closing!==null&&calculateCashflow(selectedPlan).closing!==null
  ?calculateCashflow(selectedActual).closing-calculateCashflow(selectedPlan).closing:null;
 const inputForm=m=>{
  if(m===month)return form;
  const draft=drafts[keyOf(m,view)];
  return draft?convertForm(draft.form,draft.unit,unit):fromRow(getRow(m,view),unit);
 };
 const editMonth=(m,key,value)=>{
  if(m===month){edit(key,value);return;}
  const next={...inputForm(m),[key]:value};
  setDrafts(prev=>({...prev,[keyOf(m,view)]:{form:next,unit}}));
  setError('');setMessage('');
 };

 const reload=async()=>{
  if(!canView||!team?.id)return;
  const seq=++requestSeq.current;
  setLoading(true);setError('');setLinkedError('');
  const first=(fiscalYear-1)+'-08-01',last=(fiscalYear+1)+'-09-01';
  const [book,external]=await Promise.allSettled([
   client.from('cashflow_monthly').select('*').eq('team_id',team.id)
    .gte('month',first).lt('month',last).order('month'),
   owner?fetchCashflowLinkedReferences(client,team.id,fiscalYear):Promise.resolve({sales:{},payroll:{}})
  ]);
  if(seq!==requestSeq.current)return;
  if(book.status==='rejected')setError('資金繰り表の取得に失敗しました：'+(book.reason?.message||'通信エラー'));
  else if(book.value.error)setError('資金繰り表の取得に失敗しました：'+book.value.error.message);
  else setEntries(book.value.data||[]);
  if(external.status==='rejected'){
   setLinked({sales:{},payroll:{}});
   setLinkedError('登録済み売上・給与の自動参照に失敗しました：'+(external.reason?.message||'通信エラー'));
  }else setLinked(external.value);
  setLoading(false);
 };
 useEffect(()=>{if(canView&&team?.id)reload()},[canView,team?.id,fiscalYear]);
 useEffect(()=>{
  const wrap=sheetRef.current;
  const header=wrap?.querySelector('[data-cashflow-month="'+month+'"]');
  if(!wrap||!header||layout==='year')return;
  // Keep the selected edit column visible on a narrow screen.
  const width=Math.max(0,wrap.clientWidth-245);
  wrap.scrollLeft=Math.max(0,header.offsetLeft-245-Math.max(0,width/3));
 },[month,loading,fiscalYear,layout]);

 useEffect(()=>{
  if(!hasChanges)return;
  const warn=event=>{event.preventDefault();event.returnValue=''};
  window.addEventListener('beforeunload',warn);
  return ()=>window.removeEventListener('beforeunload',warn);
 },[hasChanges]);
 const confirmLeave=()=>!saving&&(!hasChanges||window.confirm('未保存の入力があります。保存せずに移動しますか？'));
 useEffect(()=>{setCashlessSplit('');setPayMonthMode('previous')},[month,view,unit]);
 const selectMonth=target=>{
  if(target===month||saving||loading)return;
  if(cashflowYearStart(target)!==fiscalYear){
   if(!confirmLeave())return;
   setDrafts({});
  }else if(dirty){
   setDrafts(prev=>({...prev,[keyOf(month,view)]:{form,unit}}));
  }
  setError('');setMessage('');setMonth(target);
 };
 const selectView=target=>{
  if(target===view||!confirmLeave())return;
  setDrafts({});setError('');setMessage('');setView(target);
 };
 const selectUnit=target=>{
  if(target===unit||saving||loading)return;
  try{
   for(const draft of Object.values(drafts))convertForm(draft.form,draft.unit,target);
   const converted=Object.fromEntries(monetaryFields.map(key=>[key,cashflowYenToInput(
    cashflowCellToYen(form[key],unit,{signed:key==='opening_balance'||key==='reported_closing_balance'}),target)]));
   pendingUnitForm.current={...form,...converted};
   setError('');setMessage('');setUnit(target);
  }catch(e){setError('単位を変更できません：'+e.message)}
 };
 const edit=(key,value)=>{
  setForm(prev=>({...prev,[key]:value}));
  setDrafts(prev=>{const next={...prev};delete next[keyOf(month,view)];return next;});
  setMessage('');setError('');
 };
 const fillZero=()=>{
  if(view==='difference')return;
  const missing=CASHFLOW_KEYS.filter(key=>String(form[key]??'').trim()==='');
  if(!missing.length)return;
  if(!window.confirm('未入力の'+missing.length+'項目を0円にします。\n実際に入出金がなかったことを確認できる項目にのみ使用してください。'))return;
  setForm(prev=>({...prev,...Object.fromEntries(missing.map(key=>[key,'0']))}));
  setMessage('空欄に0円を入力しました。内容を確認したうえで保存してください。');
 };
 const selectedSales=linked.sales[month]||null;
 const payrollWorkMonth=payMonthMode==='previous'?previousMonth(month):month;
 const selectedPayroll=linked.payroll[payrollWorkMonth]||null;
 const noteWithSource=(prev,source)=>{
  const current=String(prev||'');
  return current.includes(source)?current:([current,source].filter(Boolean).join(' / ')).slice(0,1000);
 };
 const expenseScope=team?.id+'|'+month;
 const expenseSelection=owner&&view==='actual'&&expensePreview?.scope===expenseScope?expensePreview:null;
 const loadExpensePreview=async()=>{
  if(!owner||view!=='actual'||!team?.id||saving||loading||expenseBusy)return;
  setExpenseBusy(true);setExpenseError('');setExpensePreview(null);
  try{
   const [year,m]=month.split('-').map(Number);
   const next=(m===12?year+1:year)+'-'+String(m===12?1:m+1).padStart(2,'0')+'-01';
   const rows=[];
   for(let offset=0;;offset+=500){
    const result=await client.from('expenses').select('id,category,amount,payment_method').eq('team_id',team.id)
     .gte('expense_date',month+'-01').lt('expense_date',next).order('id').range(offset,offset+499);
    if(result.error)throw result.error;
    const batch=result.data||[];
    rows.push(...batch);
    if(batch.length<500)break;
   }
   const summary=paidExpenseTotals(rows);
   setExpensePreview({scope:expenseScope,...summary,selected:Object.keys(summary.amounts)});
  }catch(e){setExpenseError('経費を読み込めませんでした：'+(e?.message||'通信エラー'))}
  finally{setExpenseBusy(false)}
 };
 const applyExpenses=()=>{
  if(!expenseSelection?.selected.length||saving||loading)return;
  const updates=Object.fromEntries(expenseSelection.selected.map(key=>[key,cashflowYenToInput(expenseSelection.amounts[key],unit)]));
  setForm(prev=>({...prev,...updates,source_note:noteWithSource(prev.source_note,'経費台帳 '+month+'（支払月確認）')}));
  setDrafts(prev=>{const next={...prev};delete next[keyOf(month,view)];return next;});
  setExpensePreview(null);setError('');setMessage(labelMonth(month)+'の経費を入力欄に反映しました。「変更をまとめて保存」で保存してください。');
 };
 const applySales=()=>{
  if(view!=='actual'||!selectedSales||saving||loading)return;
  try{
   if(cashlessSplit.trim()==='')throw Error('実際に入金されたキャッシュレス額を入力してください（0円の場合も0を入力）');
   const cashless=cashflowCellToYen(cashlessSplit,unit);
   if(cashless===null||cashless>selectedSales.total)throw Error('入金済みのキャッシュレス額が売上登録額を超えています');
   const split=salesAllocation({reference:selectedSales,receivedCash:selectedSales.total-cashless,receivedCashless:cashless});
   if(!window.confirm('【入金確認】'+labelMonth(month)+'のイベント売上登録額 '+yen(selectedSales.total)+' を、現金 '+yen(split.sales_cash)+'／キャッシュレス '+yen(split.sales_cashless)+' として資金繰り実績に入力しますか？ 既に入力した売上実績がある場合は上書きします。\\nイベント収支の数字は入金証明ではありません。実際に今月入金されたこと、未収・未決済分がないことを確認してから続行してください。\\n保存ボタンを押すまでDBには反映されません。'))return;
   setForm(prev=>({
    ...prev,
    sales_cash:cashflowYenToInput(split.sales_cash,unit),
    sales_cashless:cashflowYenToInput(split.sales_cashless,unit),
    source_note:noteWithSource(prev.source_note,'イベント収支登録額 '+month+'（'+selectedSales.registered+'件、入金区分は確認入力）')
   }));
   setMessage('登録済みイベント売上を入力欄へ反映しました。入金日と内訳を照合し、保存してください。');
   setError('');
  }catch(e){setError('売上を反映できませんでした：'+(e?.message||'入力を確認してください'))}
 };
 const applyPayroll=()=>{
  if(view!=='actual'||!selectedPayroll||saving||loading)return;
  try{
   const amount=payrollPaymentSuggestion(selectedPayroll);
   if(!window.confirm('【支払確認】'+payrollWorkMonth+'分の確定給与 '+yen(amount)+'（'+selectedPayroll.confirmed+'名）を'+labelMonth(month)+'の従業員給与支出へ反映しますか？ 既に入力した従業員給与実績がある場合は上書きします。\\n給与確定額は振込記録ではありません。実際にこの月に支払われ、控除等を調整した支出額と一致していることをご確認ください。\\n保存ボタンを押すまでDBには反映されません。'))return;
   setForm(prev=>({
    ...prev,employee_salary:cashflowYenToInput(amount,unit),
    source_note:noteWithSource(prev.source_note,'確定給与 '+payrollWorkMonth+'分（'+selectedPayroll.confirmed+'名、支払月確認入力）')
   }));
   setMessage('確定給与を入力欄へ反映しました。給与振込明細を照合し、保存してください。');
   setError('');
  }catch(e){setError('給与を反映できませんでした：'+(e?.message||'入力を確認してください'))}
 };
 const save=async()=>{
  if(!owner||view==='difference'||saving||loading)return;
  setError('');setMessage('');
  let completed=0;
  let pending={...drafts};
  if(dirty||pending[keyOf(month,view)])pending[keyOf(month,view)]={form,unit};
  const candidates=Object.entries(pending).sort(([a],[b])=>a.localeCompare(b));
  if(!candidates.length)return;
  try{
   // Validate every edited month before the first write.
   const prepared=candidates.map(([key,draft])=>{
    const [m,scenario]=key.split('|');
    const input=toRow(draft.form,m,scenario,draft.unit);
    const effective=getRow(m,scenario);
    if(effective)input.opening_balance=effective.opening_balance;
    let validated;
    try{validated=prepareCashflowMonthSave(input,m,scenario);}
    catch(e){throw Error(labelMonth(m)+'：'+e.message);}
    const base=record(m,scenario);
    const changed=monetaryFields.some(k=>validated[k]!== (base?.[k]??null));
    const hasValue=monetaryFields.some(k=>validated[k]!==null);
    if(!hasValue)throw Error(labelMonth(m)+'の金額がすべて未入力です。');
    return {key,m,scenario,validated,base,changed,draft};
   });
   const studioOverlap=prepared.some(({validated:v,base})=>
    Number(v.studio_sales_cash||0)+Number(v.studio_sales_cashless||0)>0&&
    Number(base?.studio_sales_cash||0)+Number(base?.studio_sales_cashless||0)===0&&
    Number(v.sales_cash||0)+Number(v.sales_cashless||0)>0);
   if(studioOverlap&&!window.confirm('スタジオ売上と売上高に同じ入金を二重計上していないことを確認しましたか？'))return;
   if(prepared.some(x=>x.base?.status==='reviewed'&&x.changed)&&
    !window.confirm('確認済みの金額を変更しています。変更した月と残高が変わる翌月以降は下書きに戻ります。保存しますか？'))return;
   setSaving(true);
   const auth=await client.auth.getUser();
   if(auth.error||!auth.data?.user?.id)throw Error('オーナーのログイン状態を確認できませんでした');
   for(const {key,m,scenario,validated,base,changed,draft} of prepared){
    const payload={
     team_id:team.id,...validated,
     ...Object.fromEntries(formFields.filter(k=>!monetaryFields.includes(k)).map(k=>[
      k,k==='discussion_deadline'?draft.form[k]||null:String(draft.form[k]||'').trim()
     ])),
     status:changed?'draft':base?.status||'draft',
     reviewed_at:changed?null:base?.reviewed_at||null,
     reviewed_by:changed?null:base?.reviewed_by||null,
     updated_by:auth.data.user.id,updated_at:new Date().toISOString()
    };
    const response=await client.from('cashflow_monthly').upsert(payload,{onConflict:'team_id,month,scenario'});
    if(response.error)throw Error(labelMonth(m)+'：'+response.error.message);
    completed++;
    delete pending[key];
   }
   setDrafts({});
   await reload();
   setMessage(completed+'か月分を保存しました。翌月以降の繰越残高も自動更新しました。');
  }catch(e){
   setDrafts(pending);
   if(completed)await reload();
   setError('保存できませんでした：'+(e?.message||'原因不明')+
    (completed?'（'+completed+'か月分は保存済み。残りの入力は保持しています）':'。入力は保持しています。'));
  }finally{setSaving(false)}
 };
 const review=async()=>{
  if(!owner||view==='difference'||!active||hasChanges||saving||loading)return;
  setError('');setMessage('');
  try{
   validateCashflowEntry({...active,month,scenario:view},{complete:true});
   if(view==='actual'&&active.reported_closing_balance===null)
    throw Error('実績を確認するには、通帳・帳簿等で照合した月末残高を入力してください。');
   if(view==='actual'&&String(active.evidence_note||'').trim().length<5)
    throw Error('実績を確認するには、照合した資料や方法を5文字以上で記録してください。');
   const c=calculateCashflow(active);
   if(c.reconciliationDelta!==null&&c.reconciliationDelta!==0&&String(active.management_note||'').trim().length<5)
    throw Error('残高に差額があります。差額の確認事項を経営協議メモに記録してください。');
   if(!window.confirm(labelMonth(month)+'の'+(view==='plan'?'計画':'実績')+'を確認済みにしますか？\nすべての金額と照合内容を確認してください。'))return;
   setSaving(true);
   const auth=await client.auth.getUser();
   if(auth.error||!auth.data?.user?.id)throw Error('オーナーの認証情報を確認できません');
   const response=await client.from('cashflow_monthly').update({
    status:'reviewed',reviewed_at:new Date().toISOString(),reviewed_by:auth.data.user.id,
    updated_at:new Date().toISOString(),updated_by:auth.data.user.id
   }).eq('id',active.id).eq('team_id',team.id).eq('status','draft').select('id').maybeSingle();
   if(response.error)throw Error(response.error.message);
   if(!response.data)throw Error('確認対象が更新されている可能性があります。再読み込みしてください。');
   await reload();
   setMessage('確認済みになりました。数字を修正した場合は再び下書きに戻ります。');
  }catch(e){setError('確認できませんでした：'+(e?.message||'原因不明'))}
  finally{setSaving(false)}
 };
 const linkedReferenceValue=(m,row)=>{
  if(view!=='actual')return null;
  const ref=row.key==='linked_sales'?linked.sales[m]:row.key==='linked_payroll'?linked.payroll[m]:null;
  if(!ref)return null;
  return row.key==='linked_sales'?ref.registered>0?ref.total:null:ref.confirmed>0?ref.total:null;
 };
 const cellFor=(m,row)=>{
  if(row.type==='reference')return linkedReferenceValue(m,row);
  const actualRow=getRow(m,'actual'),planRow=getRow(m,'plan');
  const source=view==='difference'?null:getRow(m,view);
  const value=view==='difference'?(()=>{
   const a=cashflowSheetValue(actualRow,row.key),p=cashflowSheetValue(planRow,row.key);
   return a===null||p===null?null:a-p;
  })():cashflowSheetValue(source,row.key);
  return value;
 };
 const annual=(row)=>{
  if(row.type==='section'||row.total===false)return null;
  if(row.type==='reference'){
   const amounts=months.map(m=>linkedReferenceValue(m,row)).filter(v=>v!==null);
   return amounts.length?{value:amounts.reduce((a,b)=>a+b,0),partial:amounts.length<12}:null;
  }
  if(view==='difference'){
   const data=Object.fromEntries(months.map(m=>[m,(()=>{
    const a=cashflowSheetValue(getRow(m,'actual'),row.key),p=cashflowSheetValue(getRow(m,'plan'),row.key);
    return a===null||p===null?null:a-p;
   })()]));
   const existing=months.map(m=>data[m]).filter(v=>v!==null);
   return existing.length?{value:existing.reduce((a,b)=>a+b,0),partial:existing.length!==12}:null;
  }
  return cashflowSheetAnnualValue(rowsByMonth,row.key,months);
 };
 const basicKeys=['opening_balance','sales_cash','studio_sales_cash','sales_cashless','sales_total',
 'purchase_cost','cost_total','gross_profit','director_salary','employee_salary','transportation','entertainment',
 'outsourcing','communications','rent','utilities','other_operating','taxes','statutory_benefits',
 'expenses_total','operating_profit','long_loan_in','short_loan_in','finance_income_total',
 'long_loan_out','short_loan_out','finance_out_total','finance_balance','loan_interest','monthly_total','closing_balance'];
 const extras=CASHFLOW_SHEET_ROWS.filter(row=>row.type==='amount'&&!basicKeys.includes(row.key)&&row.key!=='reported_closing_balance');
 const extraKeys=extras.filter(row=>showDetails||months.some(m=>Number(getRow(m,view)?.[row.key]||0)!==0)).map(row=>row.key);
 const orderedKeys=[...basicKeys];
 for(const key of extraKeys){
  const before=key==='studio_sales_cashless'?'sales_total':key==='advertising'?'expenses_total':key==='other_finance_in'?'finance_income_total':'finance_out_total';
  orderedKeys.splice(orderedKeys.indexOf(before),0,key);
 }
 const displayedRows=orderedKeys.map(key=>{
  const row={...CASHFLOW_SHEET_ROWS.find(r=>r.key===key)};
  if(key==='closing_balance')row.label='翌月繰越現金・預金';
  if(key==='studio_sales_cash')row.label='スタジオ売上（現金）';
  if(key==='expenses_total')row.label='経費合計';
  if(key==='operating_profit')row.label='営業利益';
  if(key==='finance_out_total'){row.key='loan_repayment_total';row.label='支出合計（借入返済等）';}
  if(key==='finance_balance'){row.key='financing_balance_before_interest';row.label='差引過不足';}
  return row;
 });
 if(showDetails)displayedRows.push(...CASHFLOW_SHEET_ROWS.filter(r=>['reported_closing_balance','reconciliation_delta'].includes(r.key)));
 const cellInput=(row)=>owner&&row.type==='amount'&&view!=='difference';
 const editable=owner&&view!=='difference';
 const reviewState=chosen?.status==='reviewed'&&!hasChanges;
 if(!canView)return null;
 return <div className={'cashflow-sheet-page '+(layout==='month'?'cashflow-month-layout':'')}>
  <header className="cashflow-sheet-head">
   <div><h2>資金繰り表</h2><p>{fiscalYear}年9月〜{fiscalYear+1}年8月 ｜ 勘定項目を縦、月を横にした12か月一覧</p></div>
   <span>{owner?'オーナー管理':'制作：閲覧専用'}</span>
  </header>
  <div className="cashflow-sheet-toolbar">
   <div className="cashflow-sheet-switch" role="group" aria-label="実績または計画">
    <button type="button" className={view==='plan'?'active':''} onClick={()=>selectView('plan')}>計画</button>
    <button type="button" className={view==='actual'?'active':''} onClick={()=>selectView('actual')}>実績</button>
    <button type="button" className={view==='difference'?'active':''} onClick={()=>selectView('difference')}>差異（実績−計画）</button>
   </div>
   <div className="cashflow-sheet-years">
    <button type="button" onClick={()=>selectMonth((Number(month.slice(0,4))-1)+month.slice(4))}>‹ 前年度</button>
    <strong>{fiscalYear}年度</strong>
    <button type="button" onClick={()=>selectMonth((Number(month.slice(0,4))+1)+month.slice(4))}>翌年度 ›</button>
   </div>
   <div className="cashflow-sheet-switch" role="group" aria-label="表示単位">
    <button type="button" className={unit==='man'?'active':''} onClick={()=>selectUnit('man')}>万円</button>
    <button type="button" className={unit==='yen'?'active':''} onClick={()=>selectUnit('yen')}>円</button>
   </div>
  </div>
  <div className="cashflow-month-controls">
   <div className="cashflow-sheet-switch" role="group" aria-label="表の表示">
    <button type="button" className={layout==='month'?'active':''} onClick={()=>setLayout('month')}>月ごとに入力</button>
    <button type="button" className={layout==='year'?'active':''} onClick={()=>setLayout('year')}>12か月一覧</button>
   </div>
   <label>対象月 <input type="month" value={month} onChange={e=>{if(/^\d{4}-\d{2}$/.test(e.target.value))selectMonth(e.target.value)}} disabled={saving||loading}/></label>
  </div>
  {view!=='difference'&&<p className="cashflow-sheet-carry-note">
   {autoCarry?'月初残高は前月の計算上の月末残高から自動設定します。前月を修正して保存すると、登録済みの翌月以降も連動します。'+(carryCandidate===null?' 前月の残高が計算できないため、現在は未入力です。':''):
    '前月の登録がないため、この月の月初残高を入力してください。以降の連続した月は自動で引き継ぎます。'}
   帳簿の残高は照合用として保持します。空欄がある計算は暫定値です。
  </p>}
  {editable&&<div className="cashflow-save-bar">
   <div><strong>{labelMonth(month)}・{view==='plan'?'計画':'実績'}（単位：{unit==='yen'?'円':'万円'}）</strong>
    <small>{hasChanges?'未保存の変更あり':'保存済み内容を表示'} ／ 空欄がある合計は暫定値</small>
    <span>計算上の月末残高 <b>{parsed.error?'入力を確認':yen(currentTotals.closing)}</b>{showDetails&&<> ／ 照合差額 <b>{parsed.error?'—':yen(currentTotals.reconciliationDelta)}</b></>}</span>
   </div>
   <button type="button" onClick={save} disabled={saving||loading||!!parsed.error||!hasChanges}>{saving?'保存中…':'変更をまとめて保存'}</button>
   {parsed.error&&<p role="alert">{parsed.error}</p>}
   {error&&<p role="alert">{error}</p>}
   {message&&<p role="status">{message}</p>}
  </div>}
  <p className="cashflow-sheet-help">{owner?'各月のセルに直接入力できます。万円単位の320は320万円です。小計と繰越残高は入力中も自動計算します。空欄の「—」と0円は別です。'+(view==='difference'?'差異は比較専用です。':'変更した月は「変更をまとめて保存」で保存できます。'):'制作権限は閲覧専用です。月ごとの計画・実績・差異を確認できます。変更・保存・確認済みへの更新はオーナーのみが行えます。'}{owner&&view==='actual'?' 「参考：アプリ登録売上・確定給与」は自動取得した計上額で、現預金収支には未加算です。':''}</p>
  <button className="cashflow-detail-toggle" type="button" aria-expanded={showDetails} onClick={()=>setShowDetails(!showDetails)}>{showDetails?'詳細・帳簿との照合を閉じる':'詳細・帳簿との照合を開く'}</button>
  {showDetails&&<p className="cashflow-sheet-caution">STUDIO SNAKEの売上は「スタジオ売上（現金入金／キャッシュレス入金）」に記入してください。既存の「売上高」にスタジオ分が含まれている場合は、二重計上しないよう金額を振り分けてください。</p>}
  {owner&&view==='actual'&&<section className="cashflow-sheet-linked" aria-label="経費台帳から反映">
   <div className="cashflow-sheet-linked-heading"><div><h3>経費台帳から反映</h3>
    <p>{labelMonth(month)}の登録分を表示します。経費台帳の対象日が実際の支払月と一致することを確認してください。</p></div>
    <button type="button" onClick={loadExpensePreview} disabled={saving||loading||expenseBusy}>{expenseBusy?'読み込み中…':'取り込み額を確認'}</button>
   </div>
   {expenseError&&<p role="alert">{expenseError}</p>}
   {expenseSelection&&<div>
    <p className="hint">チェックした科目のみ、下の金額に置き換えます。手入力分を残す科目はチェックを外してください。カード・その他の支払と、収支登録だけにある外注費は含みません。</p>
    {expenseSelection.skipped>0&&<p>カード・その他の支払：{expenseSelection.skipped}件は対象外です。引落月を確認して個別に入力してください。</p>}
    {Object.keys(expenseSelection.amounts).length===0&&<p>この月に取り込み対象の経費はありません。</p>}
    {Object.entries(expenseSelection.amounts).map(([key,amount])=><p key={key}><label>
     <input type="checkbox" style={{width:'auto'}} checked={expenseSelection.selected.includes(key)} onChange={e=>{
      const checked=e.target.checked;
      setExpensePreview(prev=>prev&&({...prev,selected:checked?[...prev.selected,key]:prev.selected.filter(k=>k!==key)}));
     }}/> {CASHFLOW_SHEET_ROWS.find(row=>row.key===key)?.label}：{form[key]?form[key]+(unit==='man'?'万円':'円'):'未入力'} → {yen(amount)}
    </label></p>)}
    <div className="cashflow-sheet-actions">
     <button type="button" className="primary" disabled={!expenseSelection.selected.length||saving||loading} onClick={applyExpenses}>支払月を確認して入力欄に反映</button>
     <button type="button" onClick={()=>setExpensePreview(null)}>閉じる</button>
    </div>
   </div>}
  </section>}
  {linkedError&&<p className="cashflow-sheet-alert" role="alert">{linkedError}</p>}
  {loading?<div className="cashflow-sheet-loading">資金繰り表を読み込み中…</div>:
  <div className="cashflow-sheet-scroll" ref={sheetRef} role="region" tabIndex={0} aria-label={layout==='month'?'選択月の資金繰り入力':'12か月の資金繰り一覧'}>
   <table className="cashflow-sheet-table">
    <thead><tr>
     <th className="cashflow-sheet-label-cell">勘定項目</th>
     {visibleMonths.map(m=><th data-cashflow-month={m} className={m===month?'cashflow-sheet-selected':''} key={m}>
      <button type="button" onClick={()=>selectMonth(m)} aria-label={labelMonth(m)+(owner?'を編集':'を表示')}>{m.slice(0,4)}/{Number(m.slice(5))} <span>{m===month?'詳細の対象月':'詳細を選択'}</span></button>
     </th>)}
     {layout==='year'&&<th className="cashflow-sheet-annual">合計</th>}
    </tr></thead>
    <tbody>
     <tr className="cashflow-sheet-status-row"><th className="cashflow-sheet-label-cell">確認状況</th>
      {visibleMonths.map(m=><td key={m} className={m===month?'cashflow-sheet-selected':''}>
       {view==='difference'?'比較':(drafts[keyOf(m,view)]||(m===month&&dirty))?'未保存':(record(m,view)?.status==='reviewed'?'確認済':record(m,view)?'下書き':'未登録')}
      </td>)}
      {layout==='year'&&<td className="cashflow-sheet-annual">—</td>}
     </tr>
     {displayedRows.map((row,index)=>{
      if(row.type==='section')return <tr className="cashflow-sheet-section" key={'section-'+index}><th colSpan={visibleMonths.length+(layout==='year'?2:1)}>{row.label}</th></tr>;
      const annualValue=annual(row);
      return <tr data-cashflow-row={row.key} className={'cashflow-sheet-'+(row.kind||row.type)} key={row.key}>
       <th scope="row" className="cashflow-sheet-label-cell">{row.label}</th>
       {visibleMonths.map(m=>{
        const editingThis=cellInput(row)&&!(row.key==='opening_balance'&&workbook.has(keyOf(previousMonth(m),view)));
        const value=cellFor(m,row);
        const className=[m===month?'cashflow-sheet-selected':'',value!==null&&value<0?'cashflow-sheet-negative':'',editingThis?'cashflow-sheet-editable':''].filter(Boolean).join(' ');
        return <td key={m} className={className} >
         {editingThis?<input aria-label={labelMonth(m)+' '+row.label} type="number"
          step={unit==='man'?'0.0001':'1'} min={row.key==='opening_balance'||row.key==='reported_closing_balance'?undefined:0}
          inputMode="decimal" value={inputForm(m)[row.key]??''} placeholder="—"
          onChange={e=>editMonth(m,row.key,e.target.value)} disabled={saving||loading}/>
          :<span title={value===null?'未入力':yen(value)}>{formatCell(value,unit,view==='difference')}</span>}
        </td>
       })}
       {layout==='year'&&<td className={'cashflow-sheet-annual '+(annualValue?.value<0?'cashflow-sheet-negative':'')}>
        {annualValue?.value!==null&&annualValue?.value!==undefined?
        <span title={annualValue.partial?'一部未入力の暫定合計です':'12か月分の合計'}>{formatCell(annualValue.value,unit,view==='difference')}{annualValue.partial&&<small> *</small>}</span>:'—'}
       </td>}
      </tr>
     })}
    </tbody>
   </table>
  </div>}
  <p className="cashflow-sheet-footnote">合計欄の * は一部の月・項目が未入力の暫定合計です。勘定項目の並びは共有された資金繰り表に準拠しています。月初・月末残高は年間合計しません。マイナス残高もそのまま表示します。自動連携の参考行はキャッシュフロー合計に加算されません。</p>
  {owner&&view==='actual'&&showDetails&&<section className="cashflow-sheet-linked" aria-label="実績の自動連携">
   <div className="cashflow-sheet-linked-heading">
    <div><h3>売上・人件費の自動連携</h3><p>登録済みの金額を自動集計しています。入金・振込の事実を確認してから、実績入力欄へ反映してください。</p></div>
    <button type="button" onClick={reload} disabled={saving||loading}>連携データを更新</button>
   </div>
   <div className="cashflow-sheet-linked-grid">
    <div className="cashflow-sheet-linked-card">
     <span>イベント売上の登録額（{labelMonth(month)}）</span>
     <strong>{selectedSales?.registered?yen(selectedSales.total):'未登録'}</strong>
     <p>収支登録済み：{selectedSales?.registered||0}件 ／ 収支未登録：{selectedSales?.missing||0}件。未収金・決済の入金日やキャッシュレス区分は区別できません。</p>
     <label>今月実際に入金されたキャッシュレス額（{unit==='man'?'万円':'円'}）
      <input type="number" min="0" step={unit==='man'?'0.0001':'1'} value={cashlessSplit}
       placeholder="0円の場合も0を入力" onChange={e=>setCashlessSplit(e.target.value)} disabled={saving||loading}/>
     </label>
     <button type="button" onClick={applySales} disabled={saving||loading||!selectedSales?.registered||selectedSales.missing>0||cashlessSplit.trim()===''}>
      入金を照合して売上実績へ反映
     </button>
     <small>現金額は「登録売上 − 確認したキャッシュレス額」で計算します。イベント収支の合計と実際の入金額が異なる場合は、反映せず表の実績欄へ直接入力してください。</small>
    </div>
    <div className="cashflow-sheet-linked-card">
     <span>確定給与の登録額（勤務月ベース）</span>
     <div className="cashflow-sheet-linked-mode">
      <label>支払対象の給与月
       <select value={payMonthMode} onChange={e=>setPayMonthMode(e.target.value)}>
        <option value="previous">前月分を当月支払</option>
        <option value="current">当月分を当月支払</option>
       </select>
      </label>
     </div>
     <strong>{selectedPayroll?.confirmed?yen(selectedPayroll.total):'確定給与なし'}</strong>
     <p>{labelMonth(payrollWorkMonth)}の確定給与：{selectedPayroll?.confirmed||0}名。未確定者の金額は含まれません。給与の振込日・控除額はこのデータに含まれていません。</p>
     <button type="button" onClick={applyPayroll} disabled={saving||loading||!selectedPayroll?.confirmed}>
      支払を照合して人件費実績へ反映
     </button>
     <small>給与の実際の振込月や控除後の支出額が異なる場合は、表の「従業員給与」へ正しい金額を入力してください。二重反映しません。</small>
    </div>
   </div>

  </section>}
  {editable?<section className="cashflow-sheet-edit-footer">
   <div className="cashflow-sheet-edit-title"><div><h3>{labelMonth(month)}の{view==='plan'?'資金計画':'資金実績'}</h3><p>{reviewState?'確認済み':active?'下書き・要照合':'未登録'}　／　{dirty?'未保存の変更あり':'保存済み内容を表示'}</p></div>
    <div className="cashflow-sheet-edit-summary">
     <span>月間資金増減 <b>{yen(currentTotals.net)}</b></span>
     <span>スタジオ売上入金 <b>{yen(studioTotal)}</b></span>
     <span>計算上の月末 <b>{yen(currentTotals.closing)}</b></span>
     {showDetails&&<><span>実際の月末残高 <b>{yen(currentTotals.reportedClosing)}</b></span><span>照合差額 <b>{yen(currentTotals.reconciliationDelta)}</b></span></>}
    </div>
   </div>
   {parsed.error&&<p className="cashflow-sheet-alert" role="alert">{parsed.error}</p>}
   <div className="cashflow-sheet-actions">
    <button type="button" onClick={fillZero} disabled={saving}>未入力の項目を0円にする</button>
    <button type="button" className="primary" onClick={save} disabled={saving||loading||!!parsed.error}>{saving?'保存中…':'変更をまとめて保存'}</button>
    <button type="button" onClick={review} disabled={saving||loading||!active||hasChanges||reviewState||!currentTotals.complete}>確認済みにする</button>
   </div>
   <details className="cashflow-sheet-notes">
    <summary>根拠資料・照合・社長との協議メモ</summary>
    <div className="cashflow-sheet-notes-grid">
     <label>数値の根拠・参照資料<input maxLength={1000} value={form.source_note??''} onChange={e=>edit('source_note',e.target.value)} placeholder="例：銀行入出金明細、資金繰り表の基準計画"/></label>
     <label>実績の照合根拠<textarea rows={2} maxLength={2000} value={form.evidence_note??''} onChange={e=>edit('evidence_note',e.target.value)} placeholder="例：銀行残高・現金出納帳と照合"/></label>
     <label>経営協議メモ・差異の原因<textarea rows={2} maxLength={4000} value={form.management_note??''} onChange={e=>edit('management_note',e.target.value)} placeholder="例：差異の原因、今後の改善案、確認担当者"/></label>
     <label>社長と協議するテーマ<textarea rows={2} maxLength={800} value={form.discussion_topic??''} onChange={e=>edit('discussion_topic',e.target.value)} placeholder="例：返済予定と資金見通しの確認、支払時期の調整"/></label>
     <label>協議後の決定事項<textarea rows={2} maxLength={1200} value={form.discussion_decision??''} onChange={e=>edit('discussion_decision',e.target.value)} placeholder="未決定の場合は空欄のまま保存"/></label>
     <label>次の担当者<input maxLength={160} value={form.discussion_assignee??''} onChange={e=>edit('discussion_assignee',e.target.value)} placeholder="社長・店長など、決まってから入力"/></label>
     <label>対応期限<input type="date" value={form.discussion_deadline??''} onChange={e=>edit('discussion_deadline',e.target.value)}/></label>
    </div>
   </details>
   <p className="cashflow-sheet-review-note">確認済みにするには全勘定項目に値を入力し、実績には照合根拠と月末の確認済み残高が必要です。照合差額があれば協議メモに残してください。金額を変更して保存すると確認状態は下書きに戻ります。協議メモのみの変更では確認済みの金額を保持します。</p>
  </section>:
  <section className="cashflow-sheet-edit-footer"><h3>{labelMonth(month)}の{owner?'差異（実績 − 計画）':'資金繰り確認（閲覧のみ）'}</h3>
   <p>{owner?'残高の差異：'+yen(difference)+'。実績・計画の両方に数字がある項目のみ比較します。未入力の場合は「—」で表示します。':'この表は読み取り専用です。登録内容を変更する場合はオーナーに依頼してください。'}</p>
   {owner&&<button type="button" onClick={()=>selectView('actual')}>実績の入力に戻る</button>}
  </section>}
  {message&&<p className="cashflow-sheet-success" role="status">{message}</p>}
  {error&&<p className="cashflow-sheet-error" role="alert">{error}</p>}
 </div>;
}
