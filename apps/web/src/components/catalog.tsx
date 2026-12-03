import { useState } from 'react';
import { Beef, Boxes, Search, Pencil, ArrowUpRight, Package, ListFilter, Trash2 } from 'lucide-react';
import { useLocale } from '@/lib/context';
import { api } from '@/lib/api';
import type { Group, Product } from '@/lib/types';
import { Button } from './ui/button';
import { Empty } from './dashboard';
import { Modal, Field, Footer, useSubmit } from './forms';
function PriceForm({product,done,close}:{product:Product;done:()=>void;close:()=>void}) {
 const {t,name}=useLocale();const {busy,error,submit}=useSubmit(done);
 return <Modal title={t('changePrice')} description={name(product)} close={close}><form className="form-body" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void submit(()=>api('/products/'+product.id,'PATCH',{name:product.name,nameUz:product.name_uz,groupId:product.group_id,kind:product.kind,unit:product.unit,minimum:product.minimum,salePrice:Number(f.get('salePrice'))}));}}><Field label={t('salePrice')+' / '+t(product.unit)}><input name="salePrice" type="number" min="0" max="1000000000" step="0.01" required defaultValue={product.sale_price}/></Field><p className="hint">{t('priceHistoryHint')}</p><Footer busy={busy} error={error} close={close}/></form></Modal>;
}
function DeleteMaterialDialog({material, close, done}: {material: Product; close: () => void; done: () => void}) {
 const {t,name}=useLocale();
 const {busy,error,submit}=useSubmit(done);
 return <Modal title={t('deleteMaterial') + ' · ' + name(material)} close={()=>{if(!busy)close();}}>
   <div className="form-body">
     <p>{t('deleteMaterialHint')}</p>
     {error && <div role="alert" className="form-error">{error}</div>}
     <div className="form-footer">
       <Button variant="outline" disabled={busy} onClick={close}>{t('cancel')}</Button>
       <Button variant="destructive" disabled={busy || !navigator.onLine} onClick={()=>void submit(()=>api('/materials/'+material.id,'DELETE'))}>
         <Trash2/>{t('deleteMaterial')}
       </Button>
     </div>
   </div>
 </Modal>;
}
export function CatalogPage({products,groups,canWrite,canDeleteMaterial=false,reload,onSale,onEdit,onGroup,mode='finished'}:{products:Product[];groups:Group[];canWrite:boolean;canDeleteMaterial?:boolean;reload:()=>Promise<void>;onSale:(product:Product)=>void;onEdit:(product:Product)=>void;onGroup:()=>void;mode?:'raw'|'finished'}){
 const {t,name,num}=useLocale();const[search,setSearch]=useState(''),[group,setGroup]=useState(''),[priceId,setPriceId]=useState<string>();
 const [deleteTarget,setDeleteTarget]=useState<Product>();
 const finished=products.filter(p=>p.kind===mode&&p.active);const filtered=finished.filter(p=>(!group||p.group_id===group)&&[p.name,p.name_uz].join(' ').toLowerCase().includes(search.toLowerCase()));
 const selected=products.find(p=>p.id===priceId);const usedGroups=groups.filter(g=>finished.some(p=>p.group_id===g.id));
 return <><div className="catalog-intro"><div><span className="catalog-kicker">XO’JA · {t(mode==='raw'?'materials':'meatProduction')}</span><h2>{t(mode==='raw'?'materialsIntro':'catalogIntro')}</h2><p>{t(mode==='raw'?'materialsHint':'catalogHint')}</p></div><div className="catalog-total">{mode==='raw'?<Boxes size={30}/>:<Beef size={30}/>}<strong>{finished.length}</strong><span>{t(mode==='raw'?'rawCount':'finishedCount')}</span></div></div><section className="panel"><div className="filter-bar"><div className="search-input"><Search size={17}/><input aria-label={t('search')} placeholder={t('search')} value={search} onChange={e=>setSearch(e.target.value)}/></div><select aria-label={t('group')} value={group} onChange={e=>setGroup(e.target.value)}><option value="">{t('allGroups')}</option>{usedGroups.map(g=><option key={g.id} value={g.id}>{name(g)}</option>)}</select>{canWrite&&<Button variant="outline" onClick={onGroup}><ListFilter/>{t('newGroup')}</Button>}</div></section><div className="catalog-grid">{filtered.map(p=><article className="catalog-card" key={p.id}><div className="catalog-card-top"><span className="catalog-product-icon">{mode==='raw'?<Boxes size={28}/>:<Beef size={28}/>}</span><span className={'stock-status '+(p.quantity<p.minimum?'low':'')}>{num(p.quantity,3)} {t(p.unit)}</span>{mode==='raw' && canDeleteMaterial && <Button size="icon" variant="ghost" title={t('deleteMaterial')} aria-label={t('deleteMaterial')+' · '+name(p)} onClick={()=>setDeleteTarget(p)}><Trash2/></Button>}</div><div className="catalog-product-group">{name(groups.find(g=>g.id===p.group_id))}</div><h3>{name(p)}</h3>{mode==='raw'&&<small className="catalog-cost-label">{t('averageCost')}</small>}<div className="catalog-price"><strong>{mode==='raw'&&p.quantity===0?'—':num(mode==='raw'?p.averageCost:p.sale_price)}</strong><span>UZS / {t(p.unit)}</span>{canWrite&&mode==='finished'&&<button aria-label={t('changePrice')+' · '+name(p)} onClick={()=>setPriceId(p.id)}><Pencil size={15}/></button>}</div><div className="catalog-card-actions">{canWrite?<><Button variant="outline" size="sm" onClick={()=>onEdit(p)}><Package/>{t('editProduct')}</Button><Button size="sm" disabled={mode==='finished'&&p.quantity<=0} onClick={()=>onSale(p)}>{t(mode==='raw'?'receiveMaterial':'sellProduct')}<ArrowUpRight/></Button></>:<span className="hint">{t('catalogReadOnly')}</span>}</div></article>)}</div>{!filtered.length&&<section className="panel"><Empty filtered={finished.length>0}/></section>}{deleteTarget&&<DeleteMaterialDialog material={deleteTarget} close={()=>setDeleteTarget(undefined)} done={()=>{setDeleteTarget(undefined);void reload();}}/>}{selected&&<PriceForm product={selected} close={()=>setPriceId(undefined)} done={()=>{setPriceId(undefined);void reload();}}/>}</>;
}
