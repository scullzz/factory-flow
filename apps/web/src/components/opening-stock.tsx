import { useState, type FormEvent } from 'react';
import { Plus, Trash2, Boxes } from 'lucide-react';
import { Field, Footer, Modal, useSubmit } from './forms';
import { Button } from './ui/button';
import { useLocale, today } from '@/lib/context';
import { api } from '@/lib/api';
import { lineAmount } from '@/lib/documents';
import type { Product } from '@/lib/types';
export function OpeningStockForm({products,done,close}:{products:Product[];done:()=>void;close:()=>void}) {
 const {t,name,num}=useLocale();const {busy,error,submit}=useSubmit(done);
 const blank=()=>({key:crypto.randomUUID(),productId:'',quantity:'',unitPrice:''});
 const [lines,setLines]=useState([blank()]);
 const update=(i:number,value:Partial<ReturnType<typeof blank>>)=>setLines(old=>old.map((l,j)=>i===j?{...l,...value}:l));
 const total=lines.reduce((sum,l)=>sum+Math.round(lineAmount(Number(l.quantity),Number(l.unitPrice))*100),0)/100;
 function save(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);void submit(()=>api('/operations','POST',{kind:'opening',date:f.get('date'),note:f.get('note'),lines:lines.map(l=>({productId:l.productId,quantity:Number(l.quantity),unitPrice:Number(l.unitPrice)}))}));}
 return <Modal title={t('opening')} description={t('openingHelp')} close={close}><form className="form-body" onSubmit={save}>
  <Field label={t('openingDate')}><input name="date" type="date" max={today()} defaultValue={today().slice(0,4)+'-01-01'} required/></Field>
  <p className="hint">{t('openingOnce')}</p>
  <div className="invoice-form-heading"><h3><Boxes size={18}/> {t('openingItems')}</h3></div>
  <div className="invoice-editor">{lines.map((line,index)=>{const p=products.find(p=>p.id===line.productId);return <section className="invoice-line" key={line.key}>
   <div className="invoice-line-heading"><span>{t('line')} {index+1}</span><Button type="button" size="icon" variant="ghost" disabled={lines.length===1||busy} aria-label={t('deleteLine')+' '+(index+1)} onClick={()=>setLines(old=>old.filter((_,i)=>i!==index))}><Trash2/></Button></div>
   <Field label={t('product')}><select required value={line.productId} onChange={e=>update(index,{productId:e.target.value})}><option value="">{t('selectProduct')}</option>{(['raw','finished'] as const).map(kind=><optgroup key={kind} label={t(kind)}>{products.filter(p=>p.active&&p.kind===kind&&(p.id===line.productId||!lines.some(l=>l.productId===p.id))).map(p=><option key={p.id} value={p.id}>{name(p)} · {t(p.unit)}</option>)}</optgroup>)}</select></Field>
   <div className="form-grid"><Field label={t('quantity')+(p?' · '+t(p.unit):'')}><input required type="number" min={p?.unit==='pcs'?1:0.001} max="1000000" step={p?.unit==='pcs'?1:0.001} value={line.quantity} onChange={e=>update(index,{quantity:e.target.value})}/></Field><Field label={t('openingCost')}><input required type="number" min="0" max="1000000000" step="0.01" value={line.unitPrice} onChange={e=>update(index,{unitPrice:e.target.value})}/></Field></div>
   <div className="invoice-line-total"><span>{t('value')}</span><strong>{num(lineAmount(Number(line.quantity),Number(line.unitPrice)))} UZS</strong></div>
  </section>;})}</div>
  <Button type="button" variant="outline" disabled={busy||lines.length>=50} onClick={()=>setLines(old=>[...old,blank()])}><Plus/>{t('addInvoiceLine')}</Button>
  <p className="hint">{t('openingCostHint')}</p><div className="form-total"><span>{t('openingTotal')}</span><strong>{num(total)} <small>UZS</small></strong></div>
  <Field label={t('note')}><textarea name="note" maxLength={1000}/></Field><Footer busy={busy} error={error} close={close}/>
 </form></Modal>;
}
