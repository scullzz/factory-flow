import { Field, Footer, Modal, useSubmit } from './forms';
import { useLocale, today } from '@/lib/context';
import { api } from '@/lib/api';
import type { Counterparty } from '@/lib/types';
export function OpeningDebtForm({parties,partyId='',done,close}:{parties:Counterparty[];partyId?:string;done:()=>void;close:()=>void}){
 const {t}=useLocale();const {busy,error,submit}=useSubmit(done);
 return <Modal title={t('debt_opening')} description={t('openingDebtHelp')} close={close}><form className="form-body" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void submit(()=>api('/operations','POST',{kind:'debt_opening',date:f.get('date'),counterpartyId:f.get('party'),debtDirection:f.get('direction'),amount:Number(f.get('amount')),note:f.get('note')}));}}>
  <Field label={t('partner')}><select required name="party" defaultValue={partyId}><option value="">{t('selectPartner')}</option>{parties.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
  <Field label={t('openingDebtDirection')}><select name="direction" defaultValue="receivable"><option value="receivable">{t('openingReceivable')}</option><option value="payable">{t('openingPayable')}</option></select></Field>
  <Field label={t('openingDate')}><input name="date" type="date" required max={today()} defaultValue={today().slice(0,4)+'-01-01'}/></Field>
  <Field label={t('openingDebtAmount')}><input name="amount" required type="number" min="0.01" max="100000000000" step="0.01"/></Field>
  <p className="hint">{t('openingDebtOnce')}</p><Field label={t('note')}><textarea name="note" maxLength={1000}/></Field><Footer busy={busy} error={error} close={close}/>
 </form></Modal>;
}
