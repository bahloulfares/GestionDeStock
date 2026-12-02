import {
  IsString,
  IsOptional,
  IsNumber,
  IsInt,
  Min,
  Max,
  MinLength,
  IsBoolean,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';

/**
 * E5 : priceBuy optionnel.
 * - absent, null et chaîne vide (ou blanche) '' -> null
 * - valeur présente : nombre (ou chaîne numérique) >= 0 ; NaN / texte non numérique -> rejeté par @IsNumber
 */
export function priceBuyTransform(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    return Number(trimmed);
  }
  if (typeof value === 'number') return value;
  return NaN;
}

/**
 * J1.1 : prix de vente requis.
 * - chaîne vide (ou blanche) '' -> NaN (REFUSÉ), jamais converti en 0
 * - valeur présente : nombre (ou chaîne numérique) ; NaN / texte non numérique -> rejeté par @IsNumber
 */
export function priceSellTransform(value: unknown): number {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return NaN;
    return Number(trimmed);
  }
  if (typeof value === 'number') return value;
  return NaN;
}

/** J1.1 : prix (DECIMAL(10,3)) strictement inférieur à 10 000 000. */
export const PRICE_MAX = 9999999.999;
/** J1.1 : prix de vente minimum. */
export const PRICE_SELL_MIN = 0.001;

export class CreateProductDto {
  @ApiProperty({ example: 'Coque iPhone 15' })
  @IsString()
  @MinLength(1)
  name: string;

  @ApiPropertyOptional({ example: 'REF-001' })
  @IsOptional()
  @IsString()
  reference?: string;

  @ApiPropertyOptional({ example: 'uuid-of-category' })
  @IsOptional()
  @IsString()
  categoryId?: string;

  @ApiPropertyOptional({ example: 5.5, nullable: true })
  @IsOptional()
  @Transform(({ value }) => priceBuyTransform(value))
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(PRICE_MAX)
  priceBuy?: number | null;

  @ApiProperty({ example: 12.0 })
  @Transform(({ value }) => priceSellTransform(value))
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(PRICE_SELL_MIN)
  @Max(PRICE_MAX)
  priceSell: number;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  qty?: number;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minStock?: number;
}

export class UpdateProductDto {
  @ApiPropertyOptional({ example: 'Coque iPhone 15' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @ApiPropertyOptional({ example: 'REF-001' })
  @IsOptional()
  @IsString()
  reference?: string;

  @ApiPropertyOptional({ example: 'uuid-of-category' })
  @IsOptional()
  @IsString()
  categoryId?: string;

  @ApiPropertyOptional({ example: 5.5, nullable: true })
  @IsOptional()
  @Transform(({ value }) => priceBuyTransform(value))
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(PRICE_MAX)
  priceBuy?: number | null;

  @ApiPropertyOptional({ example: 12.0 })
  @IsOptional()
  @Transform(({ value }) => priceSellTransform(value))
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(PRICE_SELL_MIN)
  @Max(PRICE_MAX)
  priceSell?: number;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  qty?: number;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minStock?: number;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
