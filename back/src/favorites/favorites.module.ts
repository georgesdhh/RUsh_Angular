import { Controller, Delete, Get, HttpCode, Injectable, Logger, Module, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser } from '../common/auth/decorators';
import { AppException } from '../common/errors/app.exception';
import { NotificationsService } from '../notifications/notifications.module';
import { SupabaseService } from '../supabase/supabase.service';

/** Un étudiant ne suit pas plus de lieux que ça (limite anti-abus). */
const MAX_FAVORITES = 50;

@Injectable()
export class FavoritesService {
  private readonly logger = new Logger('Favorites');

  constructor(
    private readonly supabase: SupabaseService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(user: AuthUser): Promise<{ placeIds: string[] }> {
    const { data, error } = await this.supabase.admin
      .from('place_favorites')
      .select('place_id')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .returns<{ place_id: string }[]>();
    if (error) throw error;
    return { placeIds: (data ?? []).map((r) => r.place_id) };
  }

  async add(user: AuthUser, placeId: string) {
    const db = this.supabase.admin;
    const { data: place } = await db.from('places').select('id').eq('id', placeId).eq('is_active', true).maybeSingle();
    if (!place) throw new AppException('PLACE_NOT_FOUND');
    const { count } = await db.from('place_favorites').select('place_id', { count: 'exact', head: true }).eq('user_id', user.id);
    if ((count ?? 0) >= MAX_FAVORITES) throw new AppException('VALIDATION_ERROR', `${MAX_FAVORITES} favoris maximum.`);
    const { error } = await db.from('place_favorites').upsert({ user_id: user.id, place_id: placeId }, { onConflict: 'user_id,place_id', ignoreDuplicates: true });
    if (error) throw error;
    return this.list(user);
  }

  async remove(user: AuthUser, placeId: string) {
    const { error } = await this.supabase.admin.from('place_favorites').delete().eq('user_id', user.id).eq('place_id', placeId);
    if (error) throw error;
    return this.list(user);
  }

  /** Prévient tous les étudiants qui suivent ce lieu. Ne fait jamais échouer l'action qui l'a déclenchée. */
  async notifyFollowers(placeId: string, title: string, body: string): Promise<void> {
    const { data, error } = await this.supabase.admin
      .from('place_favorites')
      .select('user_id')
      .eq('place_id', placeId)
      .returns<{ user_id: string }[]>();
    if (error) {
      this.logger.warn(`Abonnés non lus (${placeId}) : ${error.message}`);
      return;
    }
    await Promise.all((data ?? []).map((r) => this.notifications.notify(r.user_id, 'info', title, body, `/?lieu=${placeId}`)));
  }
}

@ApiTags('me')
@ApiBearerAuth()
@Controller('me/favorites')
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}

  /** Identifiants des lieux favoris (du plus récent au plus ancien). */
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.favorites.list(user);
  }

  /** Ajoute un lieu aux favoris (idempotent). */
  @Put(':placeId')
  add(@CurrentUser() user: AuthUser, @Param('placeId', ParseUUIDPipe) placeId: string) {
    return this.favorites.add(user, placeId);
  }

  /** Retire un lieu des favoris (idempotent). */
  @Delete(':placeId')
  @HttpCode(200)
  remove(@CurrentUser() user: AuthUser, @Param('placeId', ParseUUIDPipe) placeId: string) {
    return this.favorites.remove(user, placeId);
  }
}

@Module({
  controllers: [FavoritesController],
  providers: [FavoritesService],
  exports: [FavoritesService],
})
export class FavoritesModule {}
