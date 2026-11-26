import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsLatitude, IsLongitude, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { DIETS, PLACE_KINDS, toArray, toBoolean, trim } from '../../common/utils/transforms';
import type { Diet, PlaceKind } from '../../common/utils/transforms';

export const PLACE_SORTS = ['relevance', 'distance', 'crowd', 'rating'] as const;
export type PlaceSort = (typeof PLACE_SORTS)[number];

export class GeoQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lng?: number;
}

export class SearchPlacesDto extends GeoQueryDto {
  /** Texte libre (nom, adresse, description) */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  q?: string;

  /** Un ou plusieurs types, séparés par des virgules : ru,cafet,restaurant,fast_food,coffee_shop,bakery */
  @IsOptional()
  @Transform(toArray)
  @IsIn(PLACE_KINDS, { each: true })
  kind?: PlaceKind[];

  @IsOptional()
  @IsUUID()
  campusId?: string;

  /** Prix maximum : 1 (€), 2 (€€), 3 (€€€) */
  @IsOptional()
  @Type(() => Number)
  @IsIn([1, 2, 3])
  priceMax?: number;

  @IsOptional()
  @IsIn(DIETS)
  diet?: Diet;

  /** true : uniquement les lieux avec une réduction active */
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  hasOffer?: boolean;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  openNow?: boolean;

  /** Rayon en km autour de lat/lng (0,1 à 20) */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  @Max(20)
  radiusKm?: number;

  @IsOptional()
  @IsIn(PLACE_SORTS)
  sort: PlaceSort = 'relevance';
}

export class SuggestionsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lng?: number;

  /** Utilisé si lat/lng absents (sinon le campus du profil) */
  @IsOptional()
  @IsUUID()
  campusId?: string;

  @IsOptional()
  @IsIn(DIETS)
  diet?: Diet;
}
