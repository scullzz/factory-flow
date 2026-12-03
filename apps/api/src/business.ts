import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Payroll } from "./payroll";
import { Settlements } from "./settlements";
import { randomUUID } from "node:crypto";
import { AuthGuard, AuthRequest, Roles } from "./auth";
import { Db, User, passwordHash, publicUser } from "./db";
import {
  CancelDto,
  FilterDto,
  GroupDto,
  OperationDto,
  ProductDto,
  UserDto,
  UserUpdateDto,
} from "./dto";
import { Operation, Product, replay, validateOperation, tradeLines } from "./ledger";
const productColumns = "id,name,name_uz,group_id,kind,unit,minimum,sale_price,active";
@Injectable()
export class Business {
  constructor(readonly db: Db) {}
  async products() {
    return (await this.db.all(
      `SELECT ${productColumns} FROM products ORDER BY name`,
      [],
    )) as Product[];
  }
  async operations() {
    return (
      (await this.db.all(
        "SELECT o.*,u.name AS author FROM operations o JOIN users u ON u.id=o.created_by ORDER BY o.date,CASE WHEN o.kind='opening' THEN 0 ELSE 1 END,o.seq",
        [],
      )) as any[]
    ).map(({ data, ...op }) => ({ ...data, ...op })) as Operation[];
  }
  async state() {
    return this.db.snapshot(async () =>
      replay(await this.products(), await this.operations()),
    );
  }
  async create(dto: OperationDto, userId: string) {
    return this.db.transaction(async () => {
      validateOperation(dto, await this.products());
      if(dto.kind==='adjustment'){
        const a=dto.adjustment!,current=(await this.state()).inventory.find(p=>p.id===a.productId)!;
        if(Math.round(current.quantity*1000)!==Math.round(a.expectedQuantity*1000))throw new ConflictException('STOCK_CHANGED');
        const delta=(Math.round(a.actualQuantity*1000)-Math.round(current.quantity*1000))/1000;
        if(delta===0)throw new BadRequestException('STOCK_UNCHANGED');
        (dto as Operation).adjustmentDelta=delta;(dto as Operation).adjustmentBefore=current.quantity;
      }
      if(dto.kind==='opening') {
        if(dto.counterparty||dto.counterpartyId||dto.paidAmount!=null||dto.dueDate)throw new BadRequestException('INVALID_SETTLEMENT_FIELDS');
        const previous=(await this.operations()).filter(o=>!o.cancelled);
        for(const line of dto.lines!) {
          if(previous.some(o=>o.kind==='opening'&&tradeLines(o).some(l=>l.productId===line.productId)))throw new ConflictException('OPENING_ALREADY_EXISTS');
          if(previous.some(o=>o.date<dto.date&&(o.adjustment?.productId===line.productId||o.productId===line.productId||tradeLines(o).some(l=>l.productId===line.productId)||o.inputs?.some(l=>l.productId===line.productId))))throw new ConflictException('OPENING_AFTER_MOVEMENTS');
        }
      }
      dto = await new Settlements(this.db).prepare(dto,userId);
      const id = randomUUID();
      await this.db.execute(
        "INSERT INTO operations(id,kind,date,data,created_by,created_at,counterparty_id) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [
          id,
          dto.kind,
          dto.date,
          JSON.stringify(dto),
          userId,
          new Date().toISOString(),
          dto.counterpartyId || null,
        ],
      );
      const op = (await this.state()).operations.find((o) => o.id === id)!;
      await this.db.audit(userId, "create", "operation", id, null, dto);
      return op;
    });
  }
  async cancel(id: string, reason: string, userId: string) {
    return this.db.transaction(async () => {
      const op = (await this.operations()).find((o) => o.id === id);
      if (!op) throw new NotFoundException();
      if (op.cancelled) throw new ConflictException("ALREADY_CANCELLED");
      if(await this.db.one('SELECT id FROM payments WHERE operation_id=$1 AND cancelled=0 LIMIT 1',[id])) throw new ConflictException('CANCEL_PAYMENTS_FIRST');
      await this.db.execute(
        "UPDATE operations SET cancelled=1,cancel_reason=$1 WHERE id=$2",
        [reason, id],
      );
      await this.state(); // Reject cancellation if any dependent operation would overdraw stock.
      await this.db.audit(userId, "cancel", "operation", id, op, {
        cancelled: 1,
        reason,
      });
      return { ok: true };
    });
  }
  async filtered(f: FilterDto, ops: Operation[]) {
    if (f.from && f.to && f.from > f.to)
      throw new BadRequestException("INVALID_DATE_RANGE");
    const products = await this.products();
    return ops.filter((o) => {
      const p = products.find((p) => p.id === (o.productId||o.adjustment?.productId));
      const lineProducts=tradeLines(o).map(l=>products.find(p=>p.id===l.productId));
      const text = [
        ...lineProducts.flatMap(p=>[p?.name,p?.name_uz]),
        o.id,o.seq,
        o.author,
        o.counterparty,
        o.note,
        p?.name,
        p?.name_uz,
      ]
        .join(" ")
        .toLowerCase();
      return (
        (!f.from || o.date >= f.from) &&
        (!f.to || o.date <= f.to) &&
        (!f.kind || o.kind === f.kind) &&
        (!f.groupId ||
          p?.group_id === f.groupId ||
          lineProducts.some(p=>p?.group_id===f.groupId) ||
          o.inputs?.some(
            (i) =>
              products.find((p) => p.id === i.productId)?.group_id ===
              f.groupId,
          )) &&
        (!f.search || text.includes(f.search.toLowerCase()))
      );
    });
  }
}
@ApiTags("Factory")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller()
export class BusinessController {
  constructor(
    private service: Business,
    private db: Db,
  ) {}
  @Get("groups") async groups() {
    return await this.db.all("SELECT * FROM groups ORDER BY name", []);
  }
  @Post("groups")
  @Roles("admin", "operator")
  async addGroup(@Body() dto: GroupDto, @Req() req: AuthRequest) {
    return this.db.transaction(async () => {
      const id = randomUUID();
      if (
        await this.db.one("SELECT id FROM groups WHERE name=$1", [
          dto.name.trim(),
        ])
      )
        throw new ConflictException("GROUP_EXISTS");
      await this.db.execute("INSERT INTO groups VALUES($1,$2,$3)", [
        id,
        dto.name.trim(),
        dto.nameUz.trim(),
      ]);
      await this.db.audit(req.user.id, "create", "group", id, null, dto);
      return { id };
    });
  }
  @Get("products") async products() {
    return (await this.service.state()).inventory;
  }
  @Post("products")
  @Roles("admin", "operator")
  async addProduct(@Body() dto: ProductDto, @Req() req: AuthRequest) {
    return this.db.transaction(async () => {
      if (
        !(await this.db.one("SELECT id FROM groups WHERE id=$1", [dto.groupId]))
      )
        throw new BadRequestException("GROUP_REQUIRED");
      const id = randomUUID();
      await this.db.execute(
        "INSERT INTO products(id,name,name_uz,group_id,kind,unit,minimum,sale_price) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
        [
          id,
          dto.name.trim(),
          dto.nameUz.trim(),
          dto.groupId,
          dto.kind,
          dto.unit,
          dto.minimum,
          dto.salePrice ?? 0,
        ],
      );
      await this.db.audit(req.user.id, "create", "product", id, null, dto);
      return { id };
    });
  }
  @Delete("materials/:id")
  @Roles("admin")
  async deleteMaterial(@Param("id", ParseUUIDPipe) id: string, @Req() req: AuthRequest) {
    return this.db.transaction(async () => {
      const material = await this.db.one(`SELECT ${productColumns} FROM products WHERE id=$1 AND kind='raw'`, [id]);
      if (!material) throw new NotFoundException("MATERIAL_NOT_FOUND");

      // Cancelled documents still need the material's name and unit.
      const referenced = (await this.service.operations()).some(op =>
        op.productId === id || op.adjustment?.productId === id ||
        op.lines?.some(line => line.productId === id) ||
        op.inputs?.some(input => input.productId === id)
      );
      if (referenced) throw new ConflictException("MATERIAL_HAS_DOCUMENTS");

      await this.db.execute("DELETE FROM products WHERE id=$1", [id]);
      await this.db.audit(req.user.id, "delete", "product", id, material, null);
      return { id };
    });
  }
  @Patch("products/:id")
  @Roles("admin", "operator")
  async editProduct(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ProductDto,
    @Req() req: AuthRequest,
  ) {
    return this.db.transaction(async () => {
      const before = (await this.service.products()).find((p) => p.id === id);
      if (!before) throw new NotFoundException();
      if (dto.kind !== before.kind || dto.unit !== before.unit)
        throw new BadRequestException("UNIT_KIND_IMMUTABLE");
      if (
        !(await this.db.one("SELECT id FROM groups WHERE id=$1", [dto.groupId]))
      )
        throw new BadRequestException("GROUP_REQUIRED");
      await this.db.execute(
        "UPDATE products SET name=$1,name_uz=$2,group_id=$3,minimum=$4,sale_price=$5 WHERE id=$6",
        [
          dto.name.trim(),
          dto.nameUz.trim(),
          dto.groupId,
          dto.minimum,
          dto.salePrice ?? before.sale_price ?? 0,
          id,
        ],
      );
      await this.db.audit(req.user.id, "update", "product", id, before, dto);
      return { id };
    });
  }
  @Get("operations") async operations(@Query() f: FilterDto) {
    return this.db.snapshot(async () =>
      (
        await this.service.filtered(f, (await this.service.state()).operations)
      ).reverse(),
    );
  }
  @Post("operations")
  @Roles("admin", "operator")
  async create(@Body() dto: OperationDto, @Req() req: AuthRequest) {
    return this.service.create(dto, req.user.id);
  }
  @Post("operations/:id/cancel")
  @Roles("admin")
  async cancel(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CancelDto,
    @Req() req: AuthRequest,
  ) {
    return this.service.cancel(id, dto.reason, req.user.id);
  }
  @Get("analytics") async analytics(@Query() f: FilterDto) {
    return this.db.snapshot(async () => {
      const state = await this.service.state();
      const ops = (await this.service.filtered(f, state.operations)).filter(
        (o) => !o.cancelled,
      );
      const total = (
        kind: string,
        key: "total" | "cost" | "profit" = "total",
      ) =>
        ops
          .filter((o) => o.kind === kind)
          .reduce((s, o) => s + Math.round(o[key] * 100), 0) / 100;
      const revenue = total("sale"),
        cogs = total("sale", "cost"),
        operatingExpenses = total("expense"),
        purchases = total("receipt"),
        productionCosts = total("production");
      const wages = await new Payroll(this.db).report(f);
      const expenses = Math.round((operatingExpenses + total("adjustment","cost") + wages.accrued)*100)/100;
      const daily = new Map<
        string,
        { date: string; revenue: number; spending: number; profit: number }
      >();
      for (const o of ops) {
        const d = daily.get(o.date) || {
          date: o.date,
          revenue: 0,
          spending: 0,
          profit: 0,
        };
        if (o.kind === "sale") {

          d.profit += o.profit;
        } else {

          if (o.kind === "expense") d.profit -= o.total;
          if(o.kind === "adjustment") d.profit -= o.cost;
        }
        daily.set(o.date, d);
      }
      const settlementService = new Settlements(this.db);
      const eligible = await this.service.filtered({...f,from:undefined,to:undefined},state.operations);
      const events = (await settlementService.cashEvents(eligible)).filter(e=>(!f.from||e.date>=f.from)&&(!f.to||e.date<=f.to));
      let moneyReceived=0,moneyPaid=0;
      for(const event of events){
        const d=daily.get(event.date)||{date:event.date,revenue:0,spending:0,profit:0};
        if(event.kind==='sale'){d.revenue+=event.amount;moneyReceived+=Math.round(event.amount*100);}
        else{d.spending+=event.amount;moneyPaid+=Math.round(event.amount*100);}
        daily.set(event.date,d);
      }
      for(const e of wages.entries){
        if(e.cancelled||(f.from&&e.date<f.from)||(f.to&&e.date>f.to)||e.kind==='opening')continue;
        const d=daily.get(e.date)||{date:e.date,revenue:0,spending:0,profit:0};
        if(e.kind==='accrual')d.profit-=e.amount;
        if(e.kind==='payment'){d.spending+=e.amount;moneyPaid+=Math.round(e.amount*100);}
        daily.set(e.date,d);
      }
      const debts=await settlementService.report();
      const byGroup = ((await this.groups()) as any[]).map((g) => {
        const ids = state.inventory
          .filter((p) => p.group_id === g.id)
          .map((p) => p.id);
        const sales = ops.filter(o=>o.kind==='sale').flatMap(o=>(o.lines||[]).filter(line=>ids.includes(line.productId)));
        return {...g,revenue:sales.reduce((sum,line)=>sum+Math.round(line.total*100),0)/100,profit:sales.reduce((sum,line)=>sum+Math.round(line.profit*100),0)/100};
      });
      return {
        revenue,
        cogs,
        expenses,
        salaryExpenses:wages.accrued,salaryPaid:wages.paid,salaryPayable:wages.balance,
        purchases,
        productionCosts,
        profit: Math.round((revenue - cogs - expenses) * 100) / 100,
        cashFlow: (moneyReceived-moneyPaid)/100,
        moneyReceived:moneyReceived/100,moneyPaid:moneyPaid/100,receivable:debts.receivable,payable:debts.payable,
        inventoryValue: state.inventory.reduce((s, p) => s + p.value, 0),
        operationCount: ops.length,
        daily: [...daily.values()].sort((a,b)=>a.date.localeCompare(b.date)),
        byGroup,
      };
    });
  }
  @Get("audit")
  @Roles("admin")
  async audit(@Query() f: FilterDto) {
    const rows = (await this.db.all(
      `SELECT a.seq,a.id,a.user_id,a.action,a.entity,a.entity_id,a.created_at,u.name AS author,
         CASE WHEN a.entity='product' AND jsonb_typeof(a.before_json)='object' THEN a.before_json - 'sku' ELSE a.before_json END AS before_json,
         CASE WHEN a.entity='product' AND jsonb_typeof(a.after_json)='object' THEN a.after_json - 'sku' ELSE a.after_json END AS after_json
       FROM audit a LEFT JOIN users u ON a.user_id=u.id ORDER BY a.seq DESC`,
      [],
    )) as any[];
    const day = (iso: string) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Tashkent",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(iso));
    if (f.from && f.to && f.from > f.to)
      throw new BadRequestException("INVALID_DATE_RANGE");
    return rows
      .filter(
        (r) =>
          (!f.from || day(r.created_at) >= f.from) &&
          (!f.to || day(r.created_at) <= f.to) &&
          (!f.search ||
            JSON.stringify(r).toLowerCase().includes(f.search.toLowerCase())),
      )
      .slice(0, 1000)
      .map(({ before_json, after_json, ...r }) => ({
        ...r,
        before: before_json ? before_json : null,
        after: after_json ? after_json : null,
      }));
  }
  @Get("users") @Roles("admin") async users() {
    return (
      (await this.db.all("SELECT * FROM users ORDER BY name", [])) as User[]
    ).map(publicUser);
  }
  @Post("users")
  @Roles("admin")
  async addUser(@Body() dto: UserDto, @Req() req: AuthRequest) {
    return this.db.transaction(async () => {
      if (
        await this.db.one("SELECT id FROM users WHERE lower(email)=lower($1)", [
          dto.email,
        ])
      )
        throw new ConflictException("EMAIL_EXISTS");
      if (dto.role === "admin") throw new BadRequestException("MAIN_ACCOUNT_ONLY");
      const id = randomUUID();
      await this.db.execute(
        "INSERT INTO users(id,name,email,password,role) VALUES($1,$2,$3,$4,$5)",
        [
          id,
          dto.name,
          dto.email.toLowerCase(),
          passwordHash(dto.password),
          dto.role,
        ],
      );
      await this.db.audit(req.user.id, "create", "user", id, null, {
        name: dto.name,
        email: dto.email,
        role: dto.role,
      });
      return { id };
    });
  }
  @Patch("users/:id")
  @Roles("admin")
  async updateUser(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UserUpdateDto,
    @Req() req: AuthRequest,
  ) {
    return this.db.transaction(async () => {
      const user = (await this.db.one("SELECT * FROM users WHERE id=$1", [
        id,
      ])) as User;
      if (!user) throw new NotFoundException();
      if (dto.role === "admin" && user.role !== "admin") throw new BadRequestException("MAIN_ACCOUNT_ONLY");
      if (
        id === req.user.id &&
        (dto.active === 0 || (dto.role && dto.role !== "admin"))
      )
        throw new BadRequestException("CANNOT_DISABLE_SELF");
      await this.db.execute(
        "UPDATE users SET role=$1,active=$2,password=$3 WHERE id=$4",
        [
          dto.role ?? user.role,
          dto.active ?? user.active,
          dto.password ? passwordHash(dto.password) : user.password,
          id,
        ],
      );
      await this.db.execute("DELETE FROM sessions WHERE user_id=$1", [id]);
      await this.db.audit(req.user.id, "update", "user", id, publicUser(user), {
        role: dto.role ?? user.role,
        active: dto.active ?? user.active,
        passwordChanged: !!dto.password,
      });
      return { ok: true };
    });
  }
}
