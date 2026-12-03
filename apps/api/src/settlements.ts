import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { Db } from './db';
import { documentCents,tradeLines,lineCents } from './ledger';
import { AuthGuard, AuthRequest, Roles } from './auth';
import { CancelDto, CounterpartyDto, OperationDto, PaymentDto } from './dto';
export const cents=(n:number)=>Math.round(n*100);
export const businessDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tashkent',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function validDay(value:string,future=false){const d=new Date(value+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value||(!future&&value>businessDay()))throw new BadRequestException('INVALID_DATE');}
export const invoiceTotal=(op:OperationDto)=>op.kind==='debt_opening'?cents(op.amount!):documentCents(op);
@Injectable()
export class Settlements {
 constructor(private db:Db){}
 async prepare(dto:OperationDto,userId:string){
  if(dto.kind==='debt_opening'){
    const party=await this.db.one('SELECT * FROM counterparties WHERE id=$1',[dto.counterpartyId]);
    if(!party)throw new BadRequestException('COUNTERPARTY_REQUIRED');
    const existing=await this.db.all("SELECT * FROM operations WHERE counterparty_id=$1 AND cancelled=0",[party.id]);
    if(existing.some(o=>o.kind==='debt_opening'&&o.data.debtDirection===dto.debtDirection))throw new ConflictException('OPENING_DEBT_EXISTS');
    if(existing.some(o=>o.date<dto.date&&o.kind===(dto.debtDirection==='receivable'?'sale':'receipt')))throw new ConflictException('OPENING_AFTER_MOVEMENTS');
    return {...dto,paidAmount:0,counterparty:party.name};
  }
  if(!['receipt','sale'].includes(dto.kind)){
   if(dto.counterpartyId||dto.paidAmount!=null||dto.dueDate)throw new BadRequestException('INVALID_SETTLEMENT_FIELDS');return dto;
  }
  const total=invoiceTotal(dto),paid=dto.paidAmount==null?total:cents(dto.paidAmount);
  if(paid>total)throw new BadRequestException('OVERPAYMENT');
  let party=dto.counterpartyId?await this.db.one('SELECT * FROM counterparties WHERE id=$1',[dto.counterpartyId]):null;
  if(dto.counterpartyId&&!party)throw new BadRequestException('COUNTERPARTY_REQUIRED');
  // Backward compatible free-text partners become real counterparties on new writes.
  if(!party&&dto.counterparty?.trim()){
   party=await this.db.one('SELECT * FROM counterparties WHERE lower(name)=lower($1)',[dto.counterparty.trim()]);
   if(!party)party=await this.addParty({name:dto.counterparty.trim(),phone:'',note:''},userId);
  }
  if((paid<total||dto.lines)&&!party)throw new BadRequestException('COUNTERPARTY_REQUIRED');
  if(party&&await this.db.one("SELECT id FROM operations WHERE counterparty_id=$1 AND kind='debt_opening' AND cancelled=0 AND data->>'debtDirection'=$2 AND date>$3 LIMIT 1",[party.id,dto.kind==='sale'?'receivable':'payable',dto.date]))throw new ConflictException('OPENING_AFTER_MOVEMENTS');
  if(dto.dueDate){validDay(dto.dueDate,true);if(dto.dueDate<dto.date)throw new BadRequestException('INVALID_DUE_DATE');}
  return {...dto,paidAmount:paid/100,...(party?{counterpartyId:party.id,counterparty:party.name}:{})};
 }
 async parties(){return this.db.all(`SELECT c.*,u.name AS author,
   COALESCE((SELECT jsonb_object_agg(p.product_id,p.price) FROM customer_prices p WHERE p.counterparty_id=c.id),'{}'::jsonb) AS prices
   FROM counterparties c JOIN users u ON u.id=c.created_by ORDER BY c.name`);}
 async addParty(dto:CounterpartyDto,userId:string){return this.db.transaction(async()=>{
  if(await this.db.one('SELECT id FROM counterparties WHERE lower(name)=lower($1)',[dto.name.trim()]))throw new ConflictException('COUNTERPARTY_EXISTS');
  const id=randomUUID();await this.db.execute('INSERT INTO counterparties(id,name,phone,note,created_by) VALUES($1,$2,$3,$4,$5)',[id,dto.name.trim(),dto.phone||'',dto.note||'',userId]);await this.db.audit(userId,'create','partner',id,null,dto);return (await this.db.one('SELECT * FROM counterparties WHERE id=$1',[id]))!;
 });}
 async payments(){return this.db.all('SELECT p.*,u.name AS author FROM payments p JOIN users u ON u.id=p.created_by ORDER BY p.date DESC,p.created_at DESC');}
 async report(){return this.db.snapshot(async()=>{
  const parties=await this.parties(),payments=await this.payments();
  const rows=await this.db.all("SELECT o.*,u.name AS author FROM operations o JOIN users u ON u.id=o.created_by WHERE o.kind IN ('receipt','sale','debt_opening') ORDER BY o.date DESC,o.seq DESC");
  const invoices=rows.filter(o=>!o.cancelled).map(o=>{
   const dto=o.data as OperationDto,total=invoiceTotal(dto),initial=dto.paidAmount==null?total:cents(dto.paidAmount);
   const paid=initial+payments.filter(p=>p.operation_id===o.id&&!p.cancelled).reduce((s,p)=>s+p.amount_cents,0);
   const remaining=total-paid;
   return {...dto,lines:tradeLines(dto).map(line=>({...line,total:lineCents(line)/100})),id:o.id,seq:o.seq,date:o.date,openingDebt:o.kind==='debt_opening',kind:o.kind==='debt_opening'?(dto.debtDirection==='receivable'?'sale':'receipt'):o.kind,author:o.author,total:total/100,initialPaid:initial/100,paid:paid/100,remaining:remaining/100,overdue:remaining>0&&!!dto.dueDate&&dto.dueDate<businessDay()};
  });
  const contacts=parties.map(p=>{const docs=invoices.filter(i=>i.counterpartyId===p.id);const sum=(kind:string,key:'total'|'remaining')=>docs.filter(i=>i.kind===kind&&(key!=='total'||!i.openingDebt)).reduce((s,i)=>s+cents(i[key]),0)/100;return {...p,purchases:sum('receipt','total'),sales:sum('sale','total'),payable:sum('receipt','remaining'),receivable:sum('sale','remaining'),overdue:docs.filter(i=>i.overdue).reduce((s,i)=>s+cents(i.remaining),0)/100};});
  return {contacts,invoices,payments:payments.map(p=>({...p,amount:p.amount_cents/100})),receivable:contacts.reduce((s,c)=>s+cents(c.receivable),0)/100,payable:contacts.reduce((s,c)=>s+cents(c.payable),0)/100};
 });}
 async pay(dto:PaymentDto,userId:string){return this.db.transaction(async()=>{
  validDay(dto.date);const report=await this.report(),op=report.invoices.find(o=>o.id===dto.operationId);
  if(!op)throw new NotFoundException('INVOICE_NOT_FOUND');
  if(!op.counterpartyId)throw new BadRequestException('COUNTERPARTY_REQUIRED');
  if(dto.date<op.date)throw new BadRequestException('PAYMENT_BEFORE_INVOICE');
  if(cents(dto.amount)>cents(op.remaining))throw new ConflictException('OVERPAYMENT');
  const id=randomUUID();await this.db.execute('INSERT INTO payments(id,operation_id,date,amount_cents,note,created_by) VALUES($1,$2,$3,$4,$5,$6)',[id,op.id,dto.date,cents(dto.amount),dto.note||'',userId]);await this.db.audit(userId,'create','payment',id,null,{...dto,counterpartyId:op.counterpartyId,direction:op.kind==='sale'?'in':'out'});return {id};
 });}
 async cancelPayment(id:string,reason:string,userId:string){return this.db.transaction(async()=>{const p=await this.db.one('SELECT * FROM payments WHERE id=$1',[id]);if(!p)throw new NotFoundException();if(p.cancelled)throw new ConflictException('ALREADY_CANCELLED');await this.db.execute('UPDATE payments SET cancelled=1,cancel_reason=$1 WHERE id=$2',[reason,id]);await this.db.audit(userId,'cancel','payment',id,p,{cancelled:1,reason});return {ok:true};});}
 async cashEvents(operations:any[]){const payments=await this.payments();const events:{date:string;amount:number;kind:string;operationId:string}[]=[];for(const op of operations){if(op.cancelled||op.kind==='opening'||op.kind==='adjustment')continue;if(op.kind!=='debt_opening')events.push({date:op.date,amount:['receipt','sale'].includes(op.kind)?(op.paidAmount??op.total):op.total,kind:op.kind,operationId:op.id});for(const p of payments.filter(p=>p.operation_id===op.id&&!p.cancelled))events.push({date:p.date,amount:p.amount_cents/100,kind:op.kind==='debt_opening'?(op.debtDirection==='receivable'?'sale':'receipt'):op.kind,operationId:op.id});}return events;}
}
@ApiTags('Counterparties and payments') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller()
export class SettlementsController {
 constructor(private service:Settlements){}
 @Get('counterparties') parties(){return this.service.parties();}
 @Get('settlements') report(){return this.service.report();}
 @Post('counterparties') @Roles('admin','operator') add(@Body() dto:CounterpartyDto,@Req() req:AuthRequest){return this.service.addParty(dto,req.user.id);}
 @Post('payments') @Roles('admin','operator') pay(@Body() dto:PaymentDto,@Req() req:AuthRequest){return this.service.pay(dto,req.user.id);}
 @Post('payments/:id/cancel') @Roles('admin') cancel(@Param('id',ParseUUIDPipe) id:string,@Body() dto:CancelDto,@Req() req:AuthRequest){return this.service.cancelPayment(id,dto.reason,req.user.id);}
}
