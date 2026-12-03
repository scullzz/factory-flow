import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { Type, Transform, Exclude } from "class-transformer";
const Trim = () =>
  Transform(({ value }) => (typeof value === "string" ? value.trim() : value));
export class LoginDto {
  @ApiProperty() @IsEmail() @MaxLength(200) email!: string;
  @ApiProperty() @IsString() @MaxLength(128) password!: string;
}
export class UserDto extends LoginDto {
  @ApiProperty() @Trim() @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @ApiProperty({ enum: ["admin", "operator", "viewer"] })
  @IsIn(["admin", "operator", "viewer"])
  role!: "admin" | "operator" | "viewer";
  @ApiProperty({ minLength: 12 })
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  declare password: string;
}
export class UserUpdateDto {
  @ApiPropertyOptional({ enum: ["admin", "operator", "viewer"] })
  @IsOptional()
  @IsIn(["admin", "operator", "viewer"])
  role?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @IsIn([0, 1]) active?: number;
  @ApiPropertyOptional({ minLength: 12 })
  @IsOptional()
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password?: string;
}
export class GroupDto {
  @ApiProperty() @Trim() @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @ApiProperty()
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  nameUz!: string;
}
export class ProductDto extends GroupDto {
  @ApiPropertyOptional({description: "Current selling price per unit, UZS"}) @IsOptional() @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(1000000000) salePrice?: number;
  // Discard the retired field when a cached PWA submits an older form.
  @Exclude({ toClassOnly: true }) declare sku?: string;
  @ApiProperty() @IsUUID() groupId!: string;
  @ApiProperty({ enum: ["raw", "finished"] }) @IsIn(["raw", "finished"]) kind!:
    "raw" | "finished";
  @ApiProperty({ enum: ["t", "kg", "pcs"] }) @IsIn(["t", "kg", "pcs"]) unit!:
    "t" | "kg" | "pcs";
  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(1000000)
  minimum!: number;
}
export class InputDto {
  @ApiProperty() @IsUUID() productId!: string;
  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(1000000)
  quantity!: number;
}
export class TradeLineDto extends InputDto {
  @ApiProperty({description: 'Price per product unit, UZS'})
  @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(1000000000) unitPrice!: number;
}
export class StockAdjustmentDto {
 @ApiProperty() @IsUUID() productId!:string;
 @ApiProperty() @IsNumber({maxDecimalPlaces:3}) @Min(0) @Max(1000000) actualQuantity!:number;
 @ApiProperty() @IsNumber({maxDecimalPlaces:3}) @Min(0) @Max(800000000000) expectedQuantity!:number;
 @ApiPropertyOptional({description:'Cost of added stock per unit, mandatory for a surplus'}) @IsOptional() @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(1000000000) unitCost?:number;
}
export class OperationDto {
 @ApiPropertyOptional({enum:['receivable','payable']}) @IsOptional() @IsIn(['receivable','payable']) debtDirection?:'receivable'|'payable';
 @ApiPropertyOptional({type:StockAdjustmentDto}) @IsOptional() @ValidateNested() @Type(()=>StockAdjustmentDto) adjustment?:StockAdjustmentDto;

  @ApiPropertyOptional({type:[TradeLineDto],description:'Receipt, sale or opening inventory document: 1–50 product lines. Do not combine with legacy single-product fields.'})
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50)
  @ValidateNested({each:true}) @Type(()=>TradeLineDto) lines?: TradeLineDto[];

  @ApiProperty({ enum: ["receipt", "production", "sale", "expense", "opening", "adjustment", "debt_opening"] })
  @IsIn(["receipt", "production", "sale", "expense", "opening", "adjustment", "debt_opening"])
  kind!: "receipt" | "production" | "sale" | "expense" | "opening" | "adjustment" | "debt_opening";
  @ApiProperty({ example: "2026-09-28" })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() productId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(1000000)
  quantity?: number;
  @ApiPropertyOptional({ description: "UZS per product unit" })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000000000)
  unitPrice?: number;
  @ApiPropertyOptional({
    description: "Expense or additional production cost, UZS",
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000000000)
  amount?: number;
  @ApiPropertyOptional({ type: [InputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => InputDto)
  inputs?: InputDto[];
  @ApiPropertyOptional() @IsOptional() @IsUUID() counterpartyId?: string;
  @ApiPropertyOptional({ description: 'Initially paid UZS. Omitted means fully paid for legacy clients.' }) @IsOptional() @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(8000000000000) paidAmount?: number;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) dueDate?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  counterparty?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
export class CancelDto {
  @ApiProperty()
  @Trim()
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}
export class FilterDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(["receipt", "production", "sale", "expense", "opening", "adjustment", "debt_opening"])
  kind?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() groupId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class CounterpartyDto {
 @ApiProperty() @Trim() @IsString() @MinLength(2) @MaxLength(160) name!: string;
 @ApiPropertyOptional() @IsOptional() @Trim() @IsString() @MaxLength(50) phone?: string;
 @ApiPropertyOptional() @IsOptional() @Trim() @IsString() @MaxLength(1000) note?: string;
}
export class PaymentDto {
 @ApiProperty() @IsUUID() operationId!: string;
 @ApiProperty() @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string;
 @ApiProperty() @IsNumber({maxDecimalPlaces:2}) @Min(0.01) @Max(8000000000000) amount!: number;
 @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
