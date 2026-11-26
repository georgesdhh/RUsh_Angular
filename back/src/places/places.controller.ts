import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser, Public, Roles } from '../common/auth/decorators';
import { AppException } from '../common/errors/app.exception';
import { MAX_UPLOAD_BYTES } from '../common/utils/file-validation';
import { CreatePlaceDto, PhotoUploadDto, SetOpeningHoursDto, UpdatePlaceDto, UpsertMenuDto } from './dto/place-write.dto';
import { SearchPlacesDto, SuggestionsQueryDto } from './dto/search-places.dto';
import { PlacesService } from './places.service';

@ApiTags('places')
@Controller('places')
export class PlacesController {
  constructor(private readonly places: PlacesService) {}

  /** Barre de recherche : filtres combinables, tri, pagination. */
  @Public()
  @Get()
  search(@Query() query: SearchPlacesDto) {
    return this.places.search(query);
  }

  /** Suggestions selon la position GPS (ou le campus) : meilleur RU + "Plan B" si c'est blindé. */
  @Public()
  @Get('suggestions')
  suggestions(@Query() query: SuggestionsQueryDto, @CurrentUser() user?: AuthUser) {
    return this.places.suggestions(query, user);
  }

  /** Fiche complète : horaires, contact, photos, menu du jour, affluence, note, offres actives. */
  @Public()
  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.places.detail(id);
  }

  @ApiBearerAuth()
  @Roles('admin')
  @Post()
  create(@Body() dto: CreatePlaceDto) {
    return this.places.create(dto);
  }

  @ApiBearerAuth()
  @Roles('admin', 'partner')
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePlaceDto) {
    return this.places.update(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles('admin')
  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.places.deactivate(id);
  }

  /** Remplace tous les horaires de la semaine. */
  @ApiBearerAuth()
  @Roles('admin', 'partner')
  @Put(':id/opening-hours')
  setOpeningHours(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetOpeningHoursDto) {
    return this.places.setOpeningHours(user, id, dto);
  }

  /** Crée ou remplace le menu d'une date (YYYY-MM-DD). */
  @ApiBearerAuth()
  @Roles('admin', 'partner')
  @Put(':id/menus/:date')
  upsertMenu(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('date') date: string,
    @Body() dto: UpsertMenuDto,
  ) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      throw new AppException('VALIDATION_ERROR', 'date doit être au format YYYY-MM-DD.');
    }
    return this.places.upsertMenu(user, id, date, dto);
  }

  /** Upload d'une photo (multipart, champ "photo", JPEG/PNG/WebP, 5 Mo max). */
  @ApiBearerAuth()
  @Roles('admin', 'partner')
  @Post(':id/photos')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['photo'],
      properties: { photo: { type: 'string', format: 'binary' }, caption: { type: 'string' }, cover: { type: 'boolean' } },
    },
  })
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  addPhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: PhotoUploadDto,
  ) {
    return this.places.addPhoto(user, id, file, dto);
  }

  @ApiBearerAuth()
  @Roles('admin', 'partner')
  @Delete(':id/photos/:photoId')
  @HttpCode(204)
  async removePhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    await this.places.removePhoto(user, id, photoId);
  }
}
