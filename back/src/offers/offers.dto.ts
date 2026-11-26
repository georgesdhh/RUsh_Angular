import { OmitType, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
import { DIETS, toBoolean, trim } from '../common/utils/transforms';
import type { Diet } from '../common/utils/transforms';

export class CreateOfferDto {
  @IsUUID()
  placeId: string;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  title: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  description?: string;

  /** Texte court affiché sur la carte, ex : "-30%", "1 café offert" */
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  discountLabel: string;

  /** Code à présenter en caisse (MAJUSCULES, chiffres, _ -). Jamais renvoyé dans les listes. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z0-9_-]{3,30}$/)
  code: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsIn(DIETS, { each: true })
  diets?: Diet[];

  @IsOptional()
  @IsBoolean()
  premiumOnly?: boolean;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxRedemptions?: number;

  /** Durée de validité du code une fois révélé (5 à 1440 min, défaut 90) */
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(1440)
  codeValidityMinutes?: number;

  @IsOptional()
  @IsIn(['draft', 'active'])
  status?: 'draft' | 'active';
}

export class UpdateOfferDto extends PartialType(OmitType(CreateOfferDto, ['placeId', 'status'] as const)) {
  @IsOptional()
  @IsIn(['draft', 'active', 'archived'])
  status?: 'draft' | 'active' | 'archived';
}

export class ListOffersDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  placeId?: string;

  @IsOptional()
  @IsUUID()
  campusId?: string;

  @IsOptional()
  @IsIn(DIETS)
  diet?: Diet;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  premiumOnly?: boolean;

  /** Avec lat/lng : distance calculée et tri du plus proche au plus loin */
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lng?: number;
}

export class ManageOffersDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  placeId?: string;

  @IsOptional()
  @IsIn(['draft', 'active', 'archived'])
  status?: 'draft' | 'active' | 'archived';
}
