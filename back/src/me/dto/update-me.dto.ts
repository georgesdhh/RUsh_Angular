import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { DIETS, trim } from '../../common/utils/transforms';
import type { Diet } from '../../common/utils/transforms';

export class UpdateMeDto {
  /** Pseudo public (3 à 30 caractères : lettres, chiffres, _ . -) */
  @IsOptional()
  @Transform(trim)
  @Matches(/^[A-Za-z0-9_.-]{3,30}$/, { message: 'username : 3 à 30 caractères (lettres, chiffres, _ . -)' })
  username?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  displayName?: string;

  @IsOptional()
  @IsUUID()
  campusId?: string;

  /** Régimes alimentaires préférés (filtre "Plan B" par défaut) */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsIn(DIETS, { each: true })
  diets?: Diet[];
}
