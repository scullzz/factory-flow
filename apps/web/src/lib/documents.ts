import type { Operation, Product } from './types';
export function lineAmount(quantity:number,price:number){
 if(!Number.isFinite(quantity)||!Number.isFinite(price)||quantity<0||price<0||quantity>1000000||price>1000000000)return 0;
 return Number((BigInt(Math.round(quantity*1000))*BigInt(Math.round(price*100))+500n)/1000n)/100;
}
export function operationLines(op:Pick<Operation,'lines'|'productId'|'quantity'|'unitPrice'>){
 return op.lines??(op.productId&&op.quantity!=null&&op.unitPrice!=null?[{productId:op.productId,quantity:op.quantity,unitPrice:op.unitPrice,total:lineAmount(op.quantity,op.unitPrice)}]:[]);
}
export const operationProductIds=(op:Operation)=>[op.adjustment?.productId,op.productId,...operationLines(op).map(l=>l.productId),...(op.inputs||[]).map(l=>l.productId)].filter(Boolean) as string[];
export const documentSearch=(op:Operation,products:Product[])=>operationProductIds(op).flatMap(id=>{const p=products.find(p=>p.id===id);return[p?.name,p?.name_uz];}).join(' ');
