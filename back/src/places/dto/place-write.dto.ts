import { PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { DIETS, PLACE_KINDS, trim } from '../../common/utils/transforms';
import type { Diet, PlaceKind } from '../../common/utils/transforms';

export class CreatePlaceDto {
  @IsIn(PLACE_KINDS)
  kind: PlaceKind;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  address: string;

  @Transform(trim)
  @IsString()
  @MaxLength(80)
  city: string;

  @Type(() => Number)
  @IsLatitude()
  lat: number;

  @Type(() => Number)
  @IsLongitude()
  lng: number;

  @IsOptional()
  @IsUUID()
  campusId?: string;

  @IsOptional()
  @Matches(/^\+?[0-9 .-]{6,20}$/)
  phone?: string;

  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  website?: string;

  @IsOptional()
  @IsIn([1, 2, 3])
  priceLevel?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsIn(DIETS, { each: true })
  diets?: Diet[];

  /** Admin uniquement */
  @IsOptional()
  @IsBoolean()
  isPartner?: boolean;

  /** Admin uniquement : compte partenaire qui gère la fiche */
  @IsOptional()
  @IsUUID()
  ownerId?: string;
}

export class UpdatePlaceDto extends PartialType(CreatePlaceDto) {
  /** Admin uniquement */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class OpeningHoursSlotDto {
  /** 1 = lundi … 7 = dimanche */
  @IsInt()
  @Min(1)
  @Max(7)
  weekday: number;

  /** "HH:MM" */
  @Matches(TIME)
  opensAt: string;

  /** "HH:MM" (si plus tôt que opensAt : fermeture après minuit) */
  @Matches(TIME)
  closesAt: string;
}

export class SetOpeningHoursDto {
  @IsArray()
  @ArrayMaxSize(21)
  @ValidateNested({ each: true })
  @Type(() => OpeningHoursSlotDto)
  slots: OpeningHoursSlotDto[];
}

export class UpsertMenuDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  starter?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  main?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  dessert?: string;
}

export class PhotoUploadDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  caption?: string;

  /** true : devient la photo de couverture */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  cover?: boolean;
}
