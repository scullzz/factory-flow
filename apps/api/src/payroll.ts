import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { randomUUID } from 'node:crypto';
import { Db } from './db';
import { AuthGuard, AuthRequest, Roles } from './auth';
import { CancelDto, FilterDto } from './dto';
import { businessDay, cents, validDay } from './settlements';
export class WorkerDto {
 @ApiProperty() @Transform(({value})=>typeof value==='string'?value.trim():value) @IsString() @MinLength(2) @MaxLength(100) name!:string;
 @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) position?:string;
 @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) phone?:string;
}
export class WageDto {
 @ApiProperty() @IsUUID() workerId!:string;
 @ApiProperty({enum:['accrual','payment','opening']}) @IsIn(['accrual','payment','opening']) kind!:'accrual'|'payment'|'opening';
 @ApiProperty() @Matches(/^\d{4}-\d{2}-\d{2}$/) date!:string;
 @ApiPropertyOptional({description:'Salary month YYYY-MM; for accrual only'}) @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) period?:string;
 @ApiProperty() @IsNumber({maxDecimalPlaces:2}) @Min(0.01) @Max(100000000000) amount!:number;
 @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?:string;
}
@Injectable()
export class Payroll {
 constructor(readonly db:Db){}
 async entries(){return this.db.all("SELECT e.*,u.name AS author FROM payroll_entries e JOIN users u ON u.id=e.created_by ORDER BY e.date,CASE e.kind WHEN 'opening' THEN 0 WHEN 'accrual' THEN 1 ELSE 2 END,e.seq");}
 async checkBalances(){const balances=new Map<string,number>();for(const e of await this.entries()){if(e.cancelled)continue;const n=(balances.get(e.worker_id)||0)+(e.kind==='payment'?-e.amount_cents:e.amount_cents);if(n<0)throw new ConflictException('WAGE_OVERPAYMENT');if(!Number.isSafeInteger(n)||n>8e14)throw new BadRequestException('AMOUNT_TOO_LARGE');balances.set(e.worker_id,n);}}
 async report(f:FilterDto={}){return this.db.snapshot(async()=>{
  if(f.from&&f.to&&f.from>f.to)throw new BadRequestException('INVALID_DATE_RANGE');
  const entries=(await this.entries()).map(e=>({...e,amount:e.amount_cents/100}));
  const workers=(await this.db.all('SELECT * FROM workers ORDER BY name')).map(w=>{
   const active=entries.filter(e=>e.worker_id===w.id&&!e.cancelled);
   const sum=(kind:string,period=false)=>active.filter(e=>e.kind===kind&&(!period||((!f.from||e.date>=f.from)&&(!f.to||e.date<=f.to)))).reduce((n,e)=>n+e.amount_cents,0)/100;
   return {...w,accrued:sum('accrual'),paid:sum('payment'),opening:sum('opening'),balance:Math.round((sum('accrual')+sum('opening')-sum('payment'))*100)/100,periodAccrued:sum('accrual',true),periodPaid:sum('payment',true)};
  });
  const sum=(key:string)=>workers.reduce((n,w)=>n+cents(w[key]),0)/100;
  return {workers,entries:entries.reverse(),accrued:sum('periodAccrued'),paid:sum('periodPaid'),balance:sum('balance')};
 });}
 async addWorker(dto:WorkerDto,userId:string){return this.db.transaction(async()=>{const id=randomUUID();await this.db.execute('INSERT INTO workers(id,name,position,phone,created_by) VALUES($1,$2,$3,$4,$5)',[id,dto.name.trim(),dto.position?.trim()||'',dto.phone?.trim()||'',userId]);await this.db.audit(userId,'create','worker',id,null,dto);return {id};});}
 async add(dto:WageDto,userId:string){return this.db.transaction(async()=>{
  validDay(dto.date);
  if(!['opening','accrual','payment'].includes(dto.kind)||!Number.isFinite(dto.amount)||dto.amount<=0||dto.amount>100000000000||Math.abs(dto.amount*100-cents(dto.amount))>1e-5)throw new BadRequestException('VALIDATION_ERROR');
  if(!await this.db.one('SELECT id FROM workers WHERE id=$1',[dto.workerId]))throw new NotFoundException('WORKER_REQUIRED');
  if(dto.kind==='accrual'&&(!dto.period||!/^\d{4}-(0[1-9]|1[0-2])$/.test(dto.period)||dto.period>businessDay().slice(0,7)))throw new BadRequestException('INVALID_WAGE_PERIOD');
  if(dto.kind!=='accrual'&&dto.period)throw new BadRequestException('INVALID_WAGE_PERIOD');
  const prior=(await this.entries()).filter(e=>e.worker_id===dto.workerId&&!e.cancelled);
  if(dto.kind==='opening'){
   if(prior.some(e=>e.kind==='opening'))throw new ConflictException('WAGE_OPENING_EXISTS');
   if(prior.some(e=>e.date<dto.date))throw new ConflictException('OPENING_AFTER_MOVEMENTS');
  }else if(prior.some(e=>e.kind==='opening'&&e.date>dto.date))throw new ConflictException('OPENING_AFTER_MOVEMENTS');
  const id=randomUUID();await this.db.execute('INSERT INTO payroll_entries(id,worker_id,kind,date,period,amount_cents,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,dto.workerId,dto.kind,dto.date,dto.period||dto.date.slice(0,7),cents(dto.amount),dto.note||'',userId]);
  await this.checkBalances();await this.db.audit(userId,'create','wage',id,null,dto);return {id};
 });}
 async cancel(id:string,reason:string,userId:string){return this.db.transaction(async()=>{const entry=await this.db.one('SELECT * FROM payroll_entries WHERE id=$1',[id]);if(!entry)throw new NotFoundException();if(entry.cancelled)throw new ConflictException('ALREADY_CANCELLED');await this.db.execute('UPDATE payroll_entries SET cancelled=1,cancel_reason=$1 WHERE id=$2',[reason,id]);await this.checkBalances();await this.db.audit(userId,'cancel','wage',id,entry,{reason,cancelled:1});return {ok:true};});}
}
@ApiTags('Workers and wages') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('payroll')
export class PayrollController {
 constructor(private service:Payroll){}
 @Get() report(@Query() f:FilterDto){return this.service.report(f);}
 @Post('workers') @Roles('admin','operator') worker(@Body() dto:WorkerDto,@Req() req:AuthRequest){return this.service.addWorker(dto,req.user.id);}
 @Post('entries') @Roles('admin','operator') add(@Body() dto:WageDto,@Req() req:AuthRequest){return this.service.add(dto,req.user.id);}
 @Post('entries/:id/cancel') @Roles('admin') cancel(@Param('id',ParseUUIDPipe) id:string,@Body() dto:CancelDto,@Req() req:AuthRequest){return this.service.cancel(id,dto.reason,req.user.id);}
}
