import { BadRequestException, Body, ConflictException, Controller, NotFoundException, Param, ParseUUIDPipe, Patch, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsNumber, IsUUID, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { AuthGuard, AuthRequest, Roles } from './auth';
import { Db } from './db';

class PriceChange {
  @ApiProperty() @IsUUID() productId!: string;

  @ApiProperty({type:Number, nullable:true, description:'UZS per unit, or null to use the catalogue price'})
  @ValidateIf((_, value) => value !== null) @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(1e9)
  price!: number | null;

  @ApiProperty({type:Number, nullable:true, description:'Previous personal price when opening the editor'})
  @ValidateIf((_, value) => value !== null) @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(1e9)
  previous!: number | null;
}

class EditPriceList {
  @ApiProperty({type:[PriceChange]}) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1000)
  @ArrayUnique((entry: PriceChange) => entry?.productId)
  @ValidateNested({each:true}) @Type(()=>PriceChange)
  changes!: PriceChange[];
}

@ApiTags('Customer price lists') @ApiBearerAuth() @UseGuards(AuthGuard)
@Controller('counterparties')
export class CustomerPricesController {
  constructor(private db: Db) {}

  @Patch(':id/prices') @Roles('admin','operator')
  async edit(@Param('id', ParseUUIDPipe) id:string, @Body() dto:EditPriceList, @Req() req:AuthRequest) {
    return this.db.transaction(async () => {
      const party = await this.db.one('SELECT name FROM counterparties WHERE id=$1', [id]);
      if (!party) throw new NotFoundException('COUNTERPARTY_REQUIRED');
      for (const {productId, price, previous} of dto.changes) {
        const product = await this.db.one("SELECT name FROM products WHERE id=$1 AND kind='finished' AND active=1", [productId]);
        if (!product) throw new BadRequestException('SALE_REQUIRES_FINISHED');
        const row = await this.db.one('SELECT price FROM customer_prices WHERE counterparty_id=$1 AND product_id=$2', [id, productId]);
        const current = row?.price ?? null;
        if (current === price) continue;
        if (current !== previous) throw new ConflictException('CUSTOMER_PRICE_CHANGED');
        if (price === null) {
          await this.db.execute('DELETE FROM customer_prices WHERE counterparty_id=$1 AND product_id=$2', [id, productId]);
        } else {
          await this.db.execute(`INSERT INTO customer_prices(counterparty_id,product_id,price) VALUES($1,$2,$3)
            ON CONFLICT(counterparty_id,product_id) DO UPDATE SET price=excluded.price`, [id, productId, price]);
        }
        const item = { customer:party.name, product:product.name, productId };
        await this.db.audit(req.user.id,'update','customerPriceList',id,{...item,price:current},{...item,price});
      }
      const rows = await this.db.all('SELECT product_id,price FROM customer_prices WHERE counterparty_id=$1', [id]);
      return Object.fromEntries(rows.map(row => [row.product_id, row.price]));
    });
  }
}
