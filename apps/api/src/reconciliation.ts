import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { AuthGuard } from './auth';
import { Business } from './business';
import { businessDay, Settlements, invoiceTotal } from './settlements';
import { Operation, Product, replay, StockMovement } from './ledger';
export class ReconciliationQuery {
 @ApiPropertyOptional({example:'2026-10',description:'Calendar month YYYY-MM; defaults to previous month in Asia/Tashkent'})
 @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month?:string;
 @ApiPropertyOptional({example:'2026-11',description:'Optional comparison month, evaluated in the same database snapshot'})
 @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) compareMonth?:string;
}
export function monthRange(month?:string,today=businessDay()){
 if(!month){const d=new Date(today.slice(0,7)+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);month=d.toISOString().slice(0,7);}
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<'1900-01'||month>today.slice(0,7))throw new BadRequestException('INVALID_REPORT_MONTH');
 const first=new Date(month+'-01T00:00:00Z'),next=new Date(first);next.setUTCMonth(next.getUTCMonth()+1);
 const end=new Date(next.getTime()-86400000).toISOString().slice(0,10);
 return {month,from:month+'-01',to:end>today?today:end,isCurrent:month===today.slice(0,7)};
}
const q=(n:number)=>Math.round(n*1000),c=(n:number)=>Math.round(n*100);
const zero=()=>({quantity:0,value:0});
/** Uses the exact stock mutations of the costing engine, including rounding of consumed inputs. */
export function stockReconciliation(products:Product[],operations:Operation[],range:ReturnType<typeof monthRange>){
 const history=operations.filter(o=>o.date<=range.to).map(o=>structuredClone(o));
 const events:StockMovement[]=[];
 const closing=replay(products,history,m=>events.push(m)).inventory;
 const operationIds=new Set(events.map(e=>e.operation.id));
 const rows=closing.map(product=>{
  const opening=zero(),receipt=zero(),production=zero(),initial=zero(),consumed=zero(),sold=zero(),adjustment=zero();
  let incomingValue=0,outgoingValue=0;
  const movements:Record<string,unknown>[]=[];
  for(const e of events.filter(e=>e.productId===product.id)){
   const op=e.operation;
   const baseline=op.date<range.from||(op.date===range.from&&op.kind==='opening');
   const bucket=baseline?opening:op.kind==='receipt'?receipt:op.kind==='production'?(e.quantity>0?production:consumed):op.kind==='sale'?sold:op.kind==='opening'?initial:adjustment;
   const sign=bucket===consumed||bucket===sold?-1:1;
   bucket.quantity+=q(e.quantity)*sign;bucket.value+=c(e.value)*sign;
   if(baseline)continue;
   if(e.quantity>0)incomingValue+=c(e.value);else outgoingValue-=c(e.value);
   movements.push({operationId:op.id,seq:op.seq,date:op.date,kind:op.kind,author:op.author,counterparty:op.counterparty||'',note:op.note||'',quantity:e.quantity,value:e.value,balanceQuantity:e.balanceQuantity,balanceValue:e.balanceValue});
  }
  for(const bucket of [opening,receipt,production,initial,consumed,sold,adjustment]){bucket.quantity/=1000;bucket.value/=100;}
  return {product,opening,receipt,production,initial,consumed,sold,adjustment,incomingValue:incomingValue/100,outgoingValue:outgoingValue/100,closing:{quantity:product.quantity,value:product.value},movements};
 });
 const sum=(fn:(row:typeof rows[number])=>number)=>rows.reduce((sum,r)=>sum+c(fn(r)),0)/100;
 const firstMovementDate=operations.find(o=>!o.cancelled&&['opening','receipt','production','sale','adjustment'].includes(o.kind))?.date||null;
 return {...range,firstMovementDate,rows,summary:{openingValue:sum(r=>r.opening.value),incomingValue:sum(r=>r.incomingValue),outgoingValue:sum(r=>r.outgoingValue),closingValue:sum(r=>r.closing.value)},operations:history.filter(o=>!o.cancelled&&o.date>=range.from&&operationIds.has(o.id))};
}
export async function partnerReconciliation(business:Business,range:ReturnType<typeof monthRange>){
 const service=new Settlements(business.db),parties=await service.parties(),payments=await service.payments();
 const allOperations=(await business.operations()).filter(o=>!o.cancelled&&o.counterpartyId&&['sale','receipt','debt_opening'].includes(o.kind));
 const operations=allOperations.filter(o=>o.date<=range.to);
 type Event={operationId:string;seq:number;date:string;kind:string;direction:'receivable'|'payable';amount:number;author:string;note:string;paymentId?:string;initial:boolean};
 const rows=parties.map(party=>{
  const opening={receivable:0,payable:0},closing={receivable:0,payable:0};
  let sales=0,purchases=0,received=0,paid=0,initialReceivable=0,initialPayable=0;
  const events:Event[]=[];
  for(const op of operations.filter(o=>o.counterpartyId===party.id)){
   const direction=op.kind==='debt_opening'?op.debtDirection!:op.kind==='sale'?'receivable':'payable';
   const total=invoiceTotal(op),initialPayment=op.kind==='debt_opening'?0:Math.round((op.paidAmount??total/100)*100);
   events.push({operationId:op.id,seq:op.seq,date:op.date,kind:op.kind,direction,amount:total,author:op.author||'',note:op.note||'',initial:false});
   if(initialPayment)events.push({operationId:op.id,seq:op.seq,date:op.date,kind:'payment',direction,amount:-initialPayment,author:op.author||'',note:'',initial:true});
   for(const payment of payments.filter(p=>p.operation_id===op.id&&!p.cancelled&&p.date<=range.to))events.push({operationId:op.id,seq:op.seq,date:payment.date,kind:'payment',direction,amount:-payment.amount_cents,author:payment.author,note:payment.note,paymentId:payment.id,initial:false});
  }
  events.sort((a,b)=>a.date.localeCompare(b.date)||(a.kind==='debt_opening'?0:1)-(b.kind==='debt_opening'?0:1)||a.seq-b.seq||(a.kind==='payment'?1:0)-(b.kind==='payment'?1:0)||(a.paymentId||'').localeCompare(b.paymentId||''));
  const movements=[];
  for(const e of events){
   closing[e.direction]+=e.amount;
   if(e.date<range.from||(e.date===range.from&&e.kind==='debt_opening')){opening[e.direction]+=e.amount;continue;}
   if(e.kind==='debt_opening'){if(e.direction==='receivable')initialReceivable+=e.amount;else initialPayable+=e.amount;}
   else if(e.kind==='payment'){if(e.direction==='receivable')received-=e.amount;else paid-=e.amount;}
   else if(e.direction==='receivable')sales+=e.amount;else purchases+=e.amount;
   movements.push({...e,amount:e.amount/100,balanceReceivable:closing.receivable/100,balancePayable:closing.payable/100});
  }
  opening.receivable/=100;opening.payable/=100;closing.receivable/=100;closing.payable/=100;
  return {party,opening,closing,sales:sales/100,purchases:purchases/100,received:received/100,paid:paid/100,initialReceivable:initialReceivable/100,initialPayable:initialPayable/100,movements};
 });
 const sum=(fn:(row:typeof rows[number])=>number)=>rows.reduce((sum,row)=>sum+Math.round(fn(row)*100),0)/100;
 return {...range,firstRecordDate:allOperations[0]?.date||null,rows,summary:{openingReceivable:sum(r=>r.opening.receivable),openingPayable:sum(r=>r.opening.payable),sales:sum(r=>r.sales),purchases:sum(r=>r.purchases),received:sum(r=>r.received),paid:sum(r=>r.paid),initialReceivable:sum(r=>r.initialReceivable),initialPayable:sum(r=>r.initialPayable),closingReceivable:sum(r=>r.closing.receivable),closingPayable:sum(r=>r.closing.payable)}};
}
@ApiTags('Monthly reconciliation') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('reconciliation')
export class ReconciliationController {
 constructor(private business:Business){}
 @Get('partners') partners(@Query() query:ReconciliationQuery){
  const range=monthRange(query.month),comparison=query.compareMonth?monthRange(query.compareMonth):null;
  return this.business.db.snapshot(async()=>({...await partnerReconciliation(this.business,range),...(comparison?{comparison:await partnerReconciliation(this.business,comparison)}:{})}));
 }
 @Get('stock') stock(@Query() query:ReconciliationQuery){
  const range=monthRange(query.month),comparison=query.compareMonth?monthRange(query.compareMonth):null;
  return this.business.db.snapshot(async()=>{const products=await this.business.products(),operations=await this.business.operations();return {...stockReconciliation(products,operations,range),...(comparison?{comparison:stockReconciliation(products,operations,comparison)}:{})};});
 }
}
