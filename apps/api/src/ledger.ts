import { BadRequestException, ConflictException } from "@nestjs/common";
import { OperationDto, TradeLineDto } from "./dto";
export interface Product {
  sale_price?: number;
  id: string;
  name: string;
  name_uz: string;
  group_id: string;
  kind: "raw" | "finished";
  unit: "t" | "kg" | "pcs";
  minimum: number;
  active: number;
}
export interface OperationLine extends TradeLineDto { total:number;cost:number;profit:number }
export interface Operation extends OperationDto {
  adjustmentDelta?:number;
  adjustmentBefore?:number;
  lines?: OperationLine[];
  id: string;
  seq: number;
  created_by: string;
  created_at: string;
  cancelled: number;
  cancel_reason?: string;
  author?: string;
  total: number;
  cost: number;
  profit: number;
}
export interface StockMovement {
  productId:string; quantity:number; value:number;
  balanceQuantity:number; balanceValue:number; operation:Operation;
}
export interface Stock {
  quantity: number;
  value: number;
}
const money = (n: number) => Math.round(n * 100);
const qty = (n: number) => Math.round(n * 1000);
const multiplyDivide = (a: number, b: number, divisor: number) =>
  safe(
    Number(
      (BigInt(a) * BigInt(b) + BigInt(Math.floor(divisor / 2))) /
        BigInt(divisor),
    ),
  );
function safe(n: number) {
  if (!Number.isSafeInteger(n) || Math.abs(n) > 8e14)
    throw new BadRequestException("AMOUNT_TOO_LARGE");
  return n;
}
/** A historical one-product document remains readable without rewriting its JSON. */
export function tradeLines(op:OperationDto):TradeLineDto[]{
 return op.lines ?? (op.productId&&op.quantity!=null&&op.unitPrice!=null?[{productId:op.productId,quantity:op.quantity,unitPrice:op.unitPrice}]:[]);
}
export const lineCents=(line:TradeLineDto)=>multiplyDivide(money(line.unitPrice),qty(line.quantity),1000);
export const documentCents=(op:OperationDto)=>tradeLines(op).reduce((sum,line)=>safe(sum+lineCents(line)),0);
export function validateOperation(op: OperationDto, products: Product[]) {
  const day = new Date(op.date + "T00:00:00Z");
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  if (
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== op.date ||
    op.date > today
  )
    throw new BadRequestException("INVALID_DATE");
  if(op.kind==='debt_opening'){
    if(!['receivable','payable'].includes(op.debtDirection!)||!op.counterpartyId||!Number.isFinite(op.amount)||op.amount!<=0||op.amount!>100000000000||Math.abs(op.amount!*100-Math.round(op.amount!*100))>1e-5||op.lines!=null||op.inputs!=null||op.productId||op.quantity!=null||op.unitPrice!=null||op.adjustment||op.paidAmount!=null||op.dueDate||op.counterparty)throw new BadRequestException('INVALID_OPENING_DEBT');
    return;
  }
  if(op.debtDirection!=null)throw new BadRequestException('INVALID_OPENING_DEBT');
  if(op.kind==='adjustment'){
    const a=op.adjustment,p=products.find(p=>p.id===a?.productId&&p.active);
    if(!a||!p||op.lines!=null||op.productId||op.quantity!=null||op.unitPrice!=null||op.inputs||op.amount!=null||op.counterparty||op.counterpartyId||op.paidAmount!=null||op.dueDate||!op.note?.trim()||op.note.trim().length<5)throw new BadRequestException('INVALID_STOCK_ADJUSTMENT');
    if(op.date!==today)throw new BadRequestException('ADJUSTMENT_TODAY_ONLY');
    for(const value of [a.actualQuantity,a.expectedQuantity])if(!Number.isFinite(value)||value<0||Math.abs(value*1000-Math.round(value*1000))>1e-6)throw new BadRequestException('INVALID_STOCK_ADJUSTMENT');
    if(a.actualQuantity>1000000||a.expectedQuantity>800000000000)throw new BadRequestException('INVALID_STOCK_ADJUSTMENT');
    if(p.unit==='pcs'&&!Number.isInteger(a.actualQuantity))throw new BadRequestException('WHOLE_PIECES_REQUIRED');
    if(a.actualQuantity>a.expectedQuantity&&(a.unitCost==null||!Number.isFinite(a.unitCost)||a.unitCost<0||a.unitCost>1e9||Math.abs(a.unitCost*100-Math.round(a.unitCost*100))>1e-5))throw new BadRequestException('PRICE_REQUIRED');
    return;
  }
  if(op.adjustment!=null)throw new BadRequestException('INVALID_STOCK_ADJUSTMENT');
  if (op.lines != null) {
    if(!['receipt','sale','opening'].includes(op.kind)||op.productId!=null||op.quantity!=null||op.unitPrice!=null||op.inputs!=null||op.amount!=null)throw new BadRequestException('INVALID_INVOICE_FIELDS');
    if(!Array.isArray(op.lines)||!op.lines.length||op.lines.length>50)throw new BadRequestException('INVALID_INVOICE_LINES');
    const ids=new Set<string>();
    for(const line of op.lines){
      const product=products.find(p=>p.id===line.productId&&p.active);
      if(!product)throw new BadRequestException('PRODUCT_REQUIRED');
      if(ids.has(line.productId))throw new BadRequestException('DUPLICATE_INVOICE_PRODUCT');
      ids.add(line.productId);
      if(op.kind!=='opening'&&product.kind!==(op.kind==='receipt'?'raw':'finished'))throw new BadRequestException(op.kind==='receipt'?'RECEIPT_REQUIRES_MATERIAL':'SALE_REQUIRES_FINISHED');
      if(!Number.isFinite(line.quantity)||line.quantity<=0||line.quantity>1000000||Math.abs(line.quantity*1000-Math.round(line.quantity*1000))>1e-6||!Number.isFinite(line.unitPrice)||line.unitPrice<0||line.unitPrice>1000000000||Math.abs(line.unitPrice*100-Math.round(line.unitPrice*100))>1e-5)throw new BadRequestException('INVALID_INVOICE_LINES');
      if(product.unit==='pcs'&&!Number.isInteger(line.quantity))throw new BadRequestException('WHOLE_PIECES_REQUIRED');
    }
    documentCents(op);return;
  }
  if(op.kind==='opening')throw new BadRequestException('INVALID_INVOICE_LINES');
  // Keep the legacy single-product API compatible; new UI uses typed invoice lines.
  if (op.kind === "expense") {
    if (!op.amount || op.amount <= 0 || !op.note?.trim())
      throw new BadRequestException("EXPENSE_REQUIRES_AMOUNT_NOTE");
    if (op.productId || op.quantity || op.inputs || op.unitPrice != null)
      throw new BadRequestException("INVALID_FIELDS");
    return;
  }
  const p = products.find((p) => p.id === op.productId && p.active);
  if (!p || !op.quantity) throw new BadRequestException("PRODUCT_REQUIRED");
  if (p.unit === "pcs" && !Number.isInteger(op.quantity))
    throw new BadRequestException("WHOLE_PIECES_REQUIRED");
  if (op.kind === "production") {
    if (p.kind !== "finished" || !op.inputs?.length || op.unitPrice != null)
      throw new BadRequestException("INVALID_PRODUCTION");
    const ids = new Set<string>();
    for (const input of op.inputs) {
      const raw = products.find((p) => p.id === input.productId && p.active);
      if (!raw || raw.kind !== "raw" || ids.has(raw.id))
        throw new BadRequestException("INVALID_INPUTS");
      if (raw.unit === "pcs" && !Number.isInteger(input.quantity))
        throw new BadRequestException("WHOLE_PIECES_REQUIRED");
      ids.add(raw.id);
    }
  } else if (op.unitPrice == null || op.inputs || op.amount)
    throw new BadRequestException("PRICE_REQUIRED");
}
/** Integer thousandths of a unit and tiyin. Every write replays history in date/sequence order inside a transaction. */
export function replay(products: Product[], operations: Operation[], onMovement?:(movement:StockMovement)=>void) {
  let operation:Operation;
  const stock = new Map<string, Stock>(
    products.map((p) => [p.id, { quantity: 0, value: 0 }]),
  );
  const take = (id: string, quantity: number) => {
    const s = stock.get(id);
    const q = qty(quantity);
    if (!s || s.quantity < q)
      throw new ConflictException({
        message: "INSUFFICIENT_STOCK",
        productId: id,
      });
    const cost =
      q === s.quantity ? s.value : multiplyDivide(s.value, q, s.quantity);
    s.quantity -= q;
    s.value -= cost;
    onMovement?.({productId:id,quantity:-q/1000,value:-cost/100,balanceQuantity:s.quantity/1000,balanceValue:s.value/100,operation});
    return cost;
  };
  const add = (id: string, quantity: number, value: number) => {
    const s = stock.get(id);
    if (!s) throw new BadRequestException("PRODUCT_REQUIRED");
    s.quantity = safe(s.quantity + qty(quantity));
    s.value = safe(s.value + value);
    onMovement?.({productId:id,quantity:qty(quantity)/1000,value:value/100,balanceQuantity:s.quantity/1000,balanceValue:s.value/100,operation});
  };
  const seen=new Set<string>();
  for (const op of operations) {
    operation=op;
    op.total = 0;
    op.cost = 0;
    op.profit = 0;
    if (op.cancelled) continue;
    const affected=[op.adjustment?.productId,op.productId,...tradeLines(op).map(l=>l.productId),...(op.inputs||[]).map(l=>l.productId)].filter(Boolean) as string[];
    if(op.kind==='opening'&&affected.some(id=>seen.has(id)))throw new ConflictException('OPENING_AFTER_MOVEMENTS');
    for(const id of affected)seen.add(id);
    if(op.kind==='adjustment'){
      const delta=op.adjustmentDelta!;
      if(!Number.isFinite(delta)||!op.adjustment)throw new BadRequestException('INVALID_STOCK_ADJUSTMENT');
      if(delta<0){op.cost=take(op.adjustment.productId,-delta)/100;op.total=op.cost;}
      else{const value=lineCents({productId:op.adjustment.productId,quantity:delta,unitPrice:op.adjustment.unitCost!});add(op.adjustment.productId,delta,value);op.total=value/100;}
    } else if (op.kind === "receipt" || op.kind === "sale" || op.kind === "opening") {
      let total=0,cost=0;
      op.lines=tradeLines(op).map(line=>{
        const value=lineCents(line);
        const lineCost=op.kind!=='sale'?0:take(line.productId,line.quantity);
        if(op.kind!=='sale')add(line.productId,line.quantity,value);
        total=safe(total+value);cost=safe(cost+lineCost);
        return {...line,total:value/100,cost:lineCost/100,profit:op.kind==='sale'?(value-lineCost)/100:0};
      });
      op.total=total/100;op.cost=cost/100;op.profit=op.kind==='sale'?(total-cost)/100:0;
    } else if (op.kind === "production") {
      let cost = money(op.amount || 0);
      for (const input of op.inputs!)
        cost = safe(cost + take(input.productId, input.quantity));
      add(op.productId!, op.quantity!, cost);
      op.cost = cost / 100;
      op.total = op.amount || 0;
    } else op.total = op.amount!;
  }
  return {
    operations,
    inventory: products.map((p) => {
      const s = stock.get(p.id)!;
      return {
        ...p,
        quantity: s.quantity / 1000,
        value: s.value / 100,
        averageCost: s.quantity ? s.value / 100 / (s.quantity / 1000) : 0,
      };
    }),
  };
}
