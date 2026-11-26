import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser, Public, Roles } from '../common/auth/decorators';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
import { PlacesModule } from '../places/places.module';
import { CreateOfferDto, ListOffersDto, ManageOffersDto, UpdateOfferDto } from './offers.dto';
import { OffersService } from './offers.service';

@ApiTags('offers')
@Controller()
export class OffersController {
  constructor(private readonly offers: OffersService) {}

  /** Bons plans actifs (sans le code). `locked: true` si Premium requis et utilisateur non Premium. */
  @Public()
  @Get('offers')
  list(@Query() q: ListOffersDto, @CurrentUser() me?: AuthUser) {
    return this.offers.list(q, me);
  }

  /** Offres gérées par le partenaire connecté (toutes pour un admin), avec code et nombre d'utilisations. */
  @ApiBearerAuth()
  @Roles('partner', 'admin')
  @Get('offers/manage')
  manage(@CurrentUser() user: AuthUser, @Query() q: ManageOffersDto) {
    return this.offers.manageList(user, q);
  }

  @Public()
  @Get('offers/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() me?: AuthUser) {
    return this.offers.get(id, me);
  }

  @ApiBearerAuth()
  @Roles('partner', 'admin')
  @Post('offers')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOfferDto) {
    return this.offers.create(user, dto);
  }

  @ApiBearerAuth()
  @Roles('partner', 'admin')
  @Patch('offers/:id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateOfferDto) {
    return this.offers.update(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles('partner', 'admin')
  @Delete('offers/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.offers.archive(user, id);
  }

  /**
   * Révèle le code promo (étudiant vérifié, Premium si l'offre l'exige).
   * 1 utilisation par offre et par jour ; un 2e appel le même jour renvoie le même code.
   * Erreurs : STUDENT_NOT_VERIFIED, PREMIUM_REQUIRED, OFFER_INACTIVE, OFFER_SOLD_OUT.
   */
  @ApiBearerAuth()
  @Post('offers/:id/redeem')
  @HttpCode(200)
  redeem(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.offers.redeem(user, id);
  }

  /** Historique de mes bons plans utilisés (code visible tant qu'il est valide). */
  @ApiBearerAuth()
  @Get('me/redemptions')
  myRedemptions(@CurrentUser() user: AuthUser, @Query() q: PaginationQueryDto) {
    return this.offers.myRedemptions(user, q);
  }
}

@Module({
  imports: [PlacesModule],
  controllers: [OffersController],
  providers: [OffersService],
})
export class OffersModule {}
