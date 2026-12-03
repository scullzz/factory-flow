import { useState } from 'react';
import { Field, Footer, Modal, useSubmit } from './forms';
import { useLocale, today } from '@/lib/context';
import { api } from '@/lib/api';
import type { Product } from '@/lib/types';
export function StockAdjustmentForm({product,done,close}:{product:Product;done:()=>void;close:()=>void}){
 const {t,name,num}=useLocale();const {busy,error,submit}=useSubmit(done);const [actual,setActual]=useState(String(product.quantity));
 const delta=(Math.round(Number(actual)*1000)-Math.round(product.quantity*1000))/1000;
 return <Modal title={t('adjustment')} description={t('adjustmentHelp')} close={close}><form className="form-body" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void submit(()=>api('/operations','POST',{kind:'adjustment',date:today(),note:f.get('reason'),adjustment:{productId:product.id,expectedQuantity:product.quantity,actualQuantity:Number(actual),...(delta>0?{unitCost:Number(f.get('unitCost'))}:{})}}));}}>
  <div className="wage-balance"><strong>{name(product)}</strong></div>
  <dl className="detail-list"><div><dt>{t('stockBefore')}</dt><dd>{num(product.quantity,3)} {t(product.unit)}</dd></div></dl>
  <Field label={t('actualStock')+' · '+t(product.unit)}><input required type="number" min="0" max="1000000" step={product.unit==='pcs'?1:0.001} value={actual} onChange={e=>setActual(e.target.value)}/></Field>
  <div className="wage-balance"><span>{t('stockDifference')}</span><strong>{delta>0?'+':''}{num(delta,3)} {t(product.unit)}</strong></div>
  {delta>0&&<Field label={t('openingCost')}><input required name="unitCost" type="number" min="0" max="1000000000" step="0.01" defaultValue={product.averageCost.toFixed(2)}/></Field>}
  <p className="hint">{t(delta<0?'shortageHint':'surplusHint')}</p>
  <Field label={t('adjustmentReason')}><textarea required name="reason" minLength={5} maxLength={1000}/></Field><Footer busy={busy} error={error} close={close}/>
 </form></Modal>;
}
