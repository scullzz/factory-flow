export type Language = 'ru'|'uz';
export type Kind = 'receipt'|'production'|'sale'|'expense'|'opening'|'adjustment'|'debt_opening';
export interface User { id: string; name: string; email: string; role: 'admin'|'operator'|'viewer'; active: number }
export interface Group { id: string; name: string; name_uz: string }
export interface Product { sale_price:number; id: string; name: string; name_uz: string; group_id: string; kind: 'raw'|'finished'; unit: 't'|'kg'|'pcs'; minimum: number; active: number; quantity: number; value: number; averageCost: number }
export interface DocumentLine { productId:string;quantity:number;unitPrice:number;total?:number;cost?:number;profit?:number }
export interface Operation { debtDirection?:'receivable'|'payable';openingDebt?:boolean; adjustment?:{productId:string;actualQuantity:number;expectedQuantity:number;unitCost?:number};adjustmentDelta?:number;adjustmentBefore?:number; lines?:DocumentLine[]; id: string; seq: number; kind: Kind; date: string; productId?: string; quantity?: number; unitPrice?: number; amount?: number; inputs?: { productId: string; quantity: number }[]; counterparty?: string; counterpartyId?: string; paidAmount?: number; dueDate?: string; note?: string; created_by: string; created_at: string; cancelled: number; cancel_reason?: string; author: string; total: number; cost: number; profit: number }
export interface Analytics { salaryExpenses:number;salaryPaid:number;salaryPayable:number; receivable: number; payable: number; moneyReceived:number; moneyPaid:number; revenue: number; cogs: number; expenses: number; purchases: number; productionCosts: number; profit: number; cashFlow: number; inventoryValue: number; operationCount: number; daily: { date: string; revenue: number; spending: number; profit: number }[]; byGroup: (Group & { revenue: number; profit: number })[] }
export interface Audit { id: string; action: string; entity: string; entity_id: string; author: string; created_at: string; before: unknown; after: unknown }

export interface Counterparty { prices:Record<string,number>; id:string; name:string; phone:string; note:string; author:string; purchases:number; sales:number; payable:number; receivable:number; overdue:number }
export interface Invoice extends Operation { initialPaid:number; paid:number; remaining:number; overdue:boolean }
export interface Payment { id:string;operation_id:string;date:string;amount:number;author:string;note:string;cancelled:number;cancel_reason?:string }
export interface SettlementReport { contacts:Counterparty[]; invoices:Invoice[]; payments:Payment[]; receivable:number;payable:number }

export interface Worker {id:string;name:string;position:string;phone:string;accrued:number;paid:number;opening:number;balance:number;periodAccrued:number;periodPaid:number}
export interface WageEntry {id:string;seq:number;worker_id:string;kind:'accrual'|'payment'|'opening';date:string;period:string;amount:number;note:string;author:string;cancelled:number;cancel_reason?:string}
export interface PayrollReport {workers:Worker[];entries:WageEntry[];accrued:number;paid:number;balance:number}

export interface MonthRange {month:string;from:string;to:string;isCurrent:boolean}
export interface StockBucket {quantity:number;value:number}
export interface StockHistoryMovement {operationId:string;seq:number;date:string;kind:Kind;author:string;counterparty:string;note:string;quantity:number;value:number;balanceQuantity:number;balanceValue:number}
export interface StockReconciliationRow {product:Product;opening:StockBucket;receipt:StockBucket;production:StockBucket;initial:StockBucket;consumed:StockBucket;sold:StockBucket;adjustment:StockBucket;incomingValue:number;outgoingValue:number;closing:StockBucket;movements:StockHistoryMovement[]}
export interface StockReconciliation extends MonthRange {comparison?:StockReconciliation;firstMovementDate:string|null;rows:StockReconciliationRow[];operations:Operation[];summary:{openingValue:number;incomingValue:number;outgoingValue:number;closingValue:number}}
export interface DebtBalance {receivable:number;payable:number}
export interface PartnerHistoryMovement {operationId:string;seq:number;date:string;kind:Kind|'payment';direction:'receivable'|'payable';amount:number;author:string;note:string;paymentId?:string;initial:boolean;balanceReceivable:number;balancePayable:number}
export interface PartnerReconciliationRow {party:Counterparty;opening:DebtBalance;closing:DebtBalance;sales:number;purchases:number;received:number;paid:number;initialReceivable:number;initialPayable:number;movements:PartnerHistoryMovement[]}
export interface PartnerReconciliation extends MonthRange {firstRecordDate:string|null;comparison?:PartnerReconciliation;rows:PartnerReconciliationRow[];summary:{openingReceivable:number;openingPayable:number;sales:number;purchases:number;received:number;paid:number;initialReceivable:number;initialPayable:number;closingReceivable:number;closingPayable:number}}
