import {
  IsString,
  IsOptional,
  IsNumber,
  IsInt,
  Min,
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
  @IsNumber()
  @Min(0)
  priceBuy?: number | null;

  @ApiProperty({ example: 12.0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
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
  @IsNumber()
  @Min(0)
  priceBuy?: number | null;

  @ApiPropertyOptional({ example: 12.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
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
