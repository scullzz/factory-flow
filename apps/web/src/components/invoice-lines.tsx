import { useLocale } from '@/lib/context';
import { operationLines, lineAmount } from '@/lib/documents';
import type { Operation, Product } from '@/lib/types';
export function InvoiceProducts({op,products,compact=false}:{op:Operation;products:Product[];compact?:boolean}){
 const {name,num,t}=useLocale();const lines=operationLines(op);if(op.openingDebt)return <div className="invoice-products"><strong>{t('debt_opening')}</strong><small>{t('openingDebtShort')}</small></div>;return <div className="invoice-products">{lines.slice(0,compact?3:lines.length).map((line,index)=>{const p=products.find(p=>p.id===line.productId);return <div key={index}><strong>{name(p)}</strong><small>{num(line.quantity,3)} {p?t(p.unit):''} × {num(line.unitPrice)} = {num(line.total??lineAmount(line.quantity,line.unitPrice))} UZS</small></div>;})}{compact&&lines.length>3&&<small>+{lines.length-3} {t('positions')}</small>}</div>;
}
export function InvoiceLinesTable({op,products}:{op:Operation;products:Product[]}){
 const {t,name,num}=useLocale();if(op.openingDebt)return <p className="hint">{t('openingDebtHelp')}</p>;return <div className="table-scroll invoice-lines-table"><table><thead><tr><th>№</th><th>{t('product')}</th><th>{t('unit')}</th><th>{t('quantity')}</th><th>{t('unitPrice')}</th><th>{t('sum')}</th></tr></thead><tbody>{operationLines(op).map((line,index)=>{const p=products.find(p=>p.id===line.productId);return <tr key={index}><td>{index+1}</td><td><strong>{name(p)}</strong></td><td>{p?t(p.unit):''}</td><td>{num(line.quantity,3)}</td><td>{num(line.unitPrice)}</td><td>{num(line.total??lineAmount(line.quantity,line.unitPrice))}</td></tr>;})}</tbody></table></div>;
}
