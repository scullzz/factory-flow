import { useState } from 'react';
import { api } from '@/lib/api';
import { useLocale } from '@/lib/context';
import type { Counterparty, Product } from '@/lib/types';
import { Button } from './ui/button';
import { Modal, Footer, useSubmit } from './forms';

type PriceListProps = {
  party: Counterparty;
  products: Product[];
  canWrite: boolean;
  close: () => void;
  onSaved: (id:string, prices:Record<string,number>) => void;
};

export function CustomerPriceList({party, products, canWrite, close, onSaved}: PriceListProps) {
  const {t,name,num} = useLocale();
  const [original] = useState(() => party.prices ?? {});
  const [draft,setDraft] = useState<Record<string,string>>({});
  const {busy,error,submit} = useSubmit(close);
  const finished = products.filter(p => p.kind === 'finished' && p.active);
  const changes = Object.entries(draft).map(([productId,value]) => ({
    productId, price: value === '' ? null : Number(value), previous: original[productId] ?? null
  })).filter(change => change.price !== change.previous);

  return <Modal title={t('customerPriceList')} description={party.name} close={()=>{if(!busy) close();}}>
    <form className="form-body" onSubmit={event=>{
      event.preventDefault();
      if (!canWrite) return;
      void submit(async () => {
        if (!changes.length) return;
        const prices = await api<Record<string,number>>('/counterparties/'+party.id+'/prices','PATCH',{changes});
        onSaved(party.id,prices);
      });
    }}>
      {canWrite && <p className="hint">{t('priceListHelp')}</p>}
      <div className="customer-price-head"><span>{t('product')}</span><span>{t('customerPrice')} · UZS</span></div>
      <div className="customer-price-list">
        {finished.map(product=><label key={product.id} className="customer-price-row">
          <span><strong>{name(product)}</strong><small>{t('standardPrice')} · {num(product.sale_price)} UZS / {t(product.unit)}</small></span>
          {canWrite ? <input type="number" min="0" max="1000000000" step="0.01" disabled={busy}
            aria-label={t('customerPrice')+' · '+name(product)} placeholder={String(product.sale_price)}
            value={draft[product.id] ?? original[product.id] ?? ''}
            onChange={e=>setDraft({...draft,[product.id]:e.target.value})}/>
            : <strong>{num(original[product.id] ?? product.sale_price)} UZS</strong>}
        </label>)}
      </div>
      {canWrite ? <Footer busy={busy} error={error} close={close}/> : <Button type="button" onClick={close}>{t('close')}</Button>}
    </form>
  </Modal>;
}
