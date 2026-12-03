import { useState } from 'react';
import { Plus, Search, Wallet, ArrowUpRight, Users, Download } from 'lucide-react';
import { Field, Footer, Modal, useSubmit } from './forms';
import { Button } from './ui/button';
import { useLocale, today } from '@/lib/context';
import { api, csvDownload } from '@/lib/api';
import type { PayrollReport, Worker, WageEntry, User } from '@/lib/types';
function WorkerForm({done,close}:{done:()=>void;close:()=>void}) {
 const {t}=useLocale();const {busy,error,submit}=useSubmit(done);
 return <Modal title={t('addWorker')} description={t('workerHint')} close={close}><form className="form-body" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void submit(()=>api('/payroll/workers','POST',{name:f.get('name'),position:f.get('position'),phone:f.get('phone')}));}}>
  <Field label={t('fullName')}><input name="name" minLength={2} maxLength={100} required/></Field><Field label={t('workerPosition')}><input name="position" maxLength={100}/></Field><Field label={t('phone')}><input name="phone" type="tel" maxLength={50}/></Field><Footer busy={busy} error={error} close={close}/>
 </form></Modal>;
}
function WageForm({workers,workerId='',kind,done,close}:{workers:Worker[];workerId?:string;kind:WageEntry['kind'];done:()=>void;close:()=>void}) {
 const {t,num}=useLocale();const {busy,error,submit}=useSubmit(done);const [id,setId]=useState(workerId);const worker=workers.find(w=>w.id===id);
 const title=kind==='accrual'?'accrual':kind==='payment'?'wagePayment':'wageOpening';
 return <Modal title={t(title)} description={t(kind==='accrual'?'wageAccrualHelp':kind==='payment'?'wagePaymentHelp':'wageOpeningHelp')} close={close}><form className="form-body" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void submit(()=>api('/payroll/entries','POST',{workerId:id,kind,date:f.get('date'),amount:Number(f.get('amount')),note:f.get('note'),...(kind==='accrual'?{period:f.get('period')}:{})}));}}>
  <Field label={t('worker')}><select required value={id} onChange={e=>setId(e.target.value)}><option value="">{t('selectWorker')}</option>{workers.map(w=><option key={w.id} value={w.id}>{w.name}{w.position?' · '+w.position:''}</option>)}</select></Field>
  {worker&&<div className="wage-balance"><span>{t('wageCurrentBalance')}</span><strong>{num(worker.balance)} UZS</strong></div>}
  <Field label={t(kind==='opening'?'openingDate':'date')}><input required name="date" type="date" max={today()} defaultValue={kind==='opening'?today().slice(0,4)+'-01-01':today()}/></Field>
  {kind==='accrual'&&<Field label={t('wagePeriod')}><input required name="period" type="month" max={today().slice(0,7)} defaultValue={today().slice(0,7)}/></Field>}
  <Field label={t('amount')}><input required name="amount" type="number" min="0.01" max={kind==='payment'?(worker?.balance??0):100000000000} step="0.01"/></Field>
  <Field label={t('note')}><textarea name="note" maxLength={1000}/></Field><Footer busy={busy} error={error} close={close}/>
 </form></Modal>;
}
function CancelWage({entry,done,close}:{entry:WageEntry;done:()=>void;close:()=>void}) {
 const {t}=useLocale();const {busy,error,submit}=useSubmit(done);
 return <Modal title={t('wageCancel')} description={t('wageCancelHint')} close={close}><form className="form-body" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void submit(()=>api('/payroll/entries/'+entry.id+'/cancel','POST',{reason:f.get('reason')}));}}><Field label={t('reason')}><textarea name="reason" minLength={5} maxLength={500} required/></Field><Footer busy={busy} error={error} close={close}/></form></Modal>;
}
export function PayrollPage({report,user,from,to,reload,canWrite}:{report:PayrollReport;user:User;from:string;to:string;reload:()=>void;canWrite:boolean}) {
 const {t,num,date}=useLocale();const [search,setSearch]=useState('');const [selected,setSelected]=useState('');const [form,setForm]=useState<'worker'|WageEntry['kind']|null>(null);const [cancel,setCancel]=useState<WageEntry>();
 const selectedWorker=report.workers.find(w=>w.id===selected);
 const workers=report.workers.filter(w=>[w.name,w.position,w.phone].join(' ').toLowerCase().includes(search.toLowerCase()));
 const entries=report.entries.filter(e=>(!selected||e.worker_id===selected)&&(!from||e.date>=from)&&(!to||e.date<=to)&&(!search||workers.some(w=>w.id===e.worker_id)));
 const title=(kind:WageEntry['kind'])=>t(kind==='accrual'?'accrual':kind==='payment'?'wagePayment':'wageOpening');
 const done=()=>{setForm(null);setCancel(undefined);reload();};
 const exportEntries=()=>csvDownload('payroll-'+today()+'.csv',[t('date'),t('worker'),t('operation'),t('wagePeriod'),t('sum'),t('employee'),t('status'),t('note')],entries.map(e=>[e.date,report.workers.find(w=>w.id===e.worker_id)?.name,title(e.kind),e.kind==='accrual'?e.period:'',e.amount,e.author,t(e.cancelled?'cancelled':'posted'),e.note]));
 return <>
  <div className="payroll-summary">{([['wageAccrued',report.accrued],['wagePaid',report.paid],['wageBalance',report.balance]] as const).map(([label,value])=><div className="panel wage-stat" key={label}><span>{t(label)}</span><strong>{num(value)} <small>UZS</small></strong></div>)}</div>
  <p className="page-note">{t('wageBalanceHint')}</p>
  <section className="panel payroll-guide"><Wallet size={23}/><p>{t('wageHelp')}</p></section>
  <section className="panel"><div className="panel-header"><div><h2><Users size={18}/> {t('payroll')} <span className="count-badge">{report.workers.length}</span></h2><p>{t('workerHint')}</p></div>{canWrite&&<Button onClick={()=>setForm('worker')}><Plus/>{t('addWorker')}</Button>}</div>
   <div className="filter-bar"><div className="search-input"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={t('workerSearch')} aria-label={t('workerSearch')}/></div></div>
   {workers.length?<div className="table-scroll"><table><thead><tr><th>{t('worker')}</th><th className="align-right">{t('wageAccrued')}</th><th className="align-right">{t('wagePaid')}</th><th className="align-right">{t('wageCurrentBalance')}</th><th/></tr></thead><tbody>{workers.map(w=><tr key={w.id}><td><button className="table-link" onClick={()=>setSelected(w.id)}>{w.name}</button><small className="cell-sub">{[w.position,w.phone].filter(Boolean).join(' · ')||'—'}</small></td><td className="align-right nowrap">{num(w.periodAccrued)} UZS</td><td className="align-right nowrap">{num(w.periodPaid)} UZS</td><td className="align-right nowrap"><strong>{num(w.balance)} UZS</strong></td><td><div className="row-actions">{canWrite&&<>{!report.entries.some(e=>e.worker_id===w.id&&!e.cancelled)&&<Button size="sm" variant="ghost" onClick={()=>{setSelected(w.id);setForm('opening');}}>{t('wageOpening')}</Button>}<Button size="sm" variant="outline" onClick={()=>{setSelected(w.id);setForm('accrual');}}>{t('accrual')}</Button><Button size="sm" disabled={w.balance<=0} onClick={()=>{setSelected(w.id);setForm('payment');}}>{t('wagePayment')}</Button></>}<Button size="icon" variant="ghost" aria-label={t('details')+' '+w.name} onClick={()=>setSelected(w.id)}><ArrowUpRight/></Button></div></td></tr>)}</tbody></table></div>:<p className="payroll-empty">{t(report.workers.length?'noResults':'wageNoWorkers')}</p>}
  </section>
  {report.workers.length>0&&<section className="panel"><div className="panel-header"><div><h2>{t('wageHistory')}{selectedWorker?' · '+selectedWorker.name:''}</h2><p>{t('wagePeriodHint')}</p></div><div className="row-actions">{selected&&<Button variant="ghost" onClick={()=>setSelected('')}>{t('clearFilters')}</Button>}<Button variant="outline" onClick={exportEntries}><Download/>{t('export')}</Button></div></div>
   {selectedWorker&&<div className="wage-selected"><div><strong>{selectedWorker.name}</strong><span>{t('wageCurrentBalance')}: {num(selectedWorker.balance)} UZS</span></div>{canWrite&&<div className="row-actions"><Button variant="outline" size="sm" onClick={()=>setForm('accrual')}><Plus/>{t('accrual')}</Button><Button size="sm" disabled={selectedWorker.balance<=0} onClick={()=>setForm('payment')}>{t('wagePayment')}</Button>{!report.entries.some(e=>e.worker_id===selected&&!e.cancelled)&&<Button variant="ghost" size="sm" onClick={()=>setForm('opening')}>{t('wageOpening')}</Button>}</div>}</div>}
   {entries.length?<div className="table-scroll"><table><thead><tr><th>{t('date')}</th><th>{t('worker')}</th><th>{t('operation')}</th><th className="align-right">{t('sum')}</th><th>{t('employee')}</th><th>{t('status')}</th><th/></tr></thead><tbody>{entries.map(e=><tr key={e.id} className={e.cancelled?'cancelled-row':''}><td className="nowrap">{date(e.date)}</td><td>{report.workers.find(w=>w.id===e.worker_id)?.name}</td><td><strong>{title(e.kind)}</strong><small className="cell-sub">{e.kind==='accrual'?e.period:''}{e.note?' · '+e.note:''}</small>{e.cancel_reason&&<small className="cell-sub">{e.cancel_reason}</small>}</td><td className="align-right nowrap">{e.kind==='payment'?'−':'+'}{num(e.amount)} UZS</td><td>{e.author}</td><td>{t(e.cancelled?'cancelled':'posted')}</td><td>{canWrite&&user.role==='admin'&&!e.cancelled&&<Button size="sm" variant="ghost" onClick={()=>setCancel(e)}>{t('wageCancel')}</Button>}</td></tr>)}</tbody></table></div>:<p className="payroll-empty">{t('wageNoEntries')}</p>}
  </section>}
  {form==='worker'&&<WorkerForm done={done} close={()=>setForm(null)}/>}{form&&form!=='worker'&&<WageForm workers={report.workers} workerId={selected} kind={form} done={done} close={()=>setForm(null)}/>}{cancel&&<CancelWage entry={cancel} done={done} close={()=>setCancel(undefined)}/>}
 </>;
}
