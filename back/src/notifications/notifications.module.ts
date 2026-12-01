import { Body, Controller, Get, Global, Injectable, Logger, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsOptional, IsUUID } from 'class-validator';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser } from '../common/auth/decorators';
import { unwrap } from '../common/errors/supabase-error.mapper';
import { SupabaseService } from '../supabase/supabase.service';

export type NotificationKind = 'student_verified' | 'student_rejected' | 'premium_activated' | 'reward_purchased' | 'info';

export class MarkReadDto {
  /** Identifiants à marquer comme lus (toutes les notifications si absent). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  ids?: string[];
}

interface NotificationRow {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');

  constructor(private readonly supabase: SupabaseService) {}

  /** Crée une notification. Ne fait jamais échouer l'action qui l'a déclenchée. */
  async notify(userId: string, kind: NotificationKind, title: string, body?: string, link?: string): Promise<void> {
    const { error } = await this.supabase.admin
      .from('notifications')
      .insert({ user_id: userId, kind, title, body: body ?? null, link: link ?? null });
    if (error) this.logger.warn(`Notification non créée (${kind}) : ${error.message}`);
  }

  async list(user: AuthUser) {
    const db = this.supabase.admin;
    const [items, unread] = await Promise.all([
      db
        .from('notifications')
        .select('id, kind, title, body, link, read_at, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(30)
        .returns<NotificationRow[]>(),
      db.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', user.id).is('read_at', null),
    ]);
    return {
      unreadCount: unread.count ?? 0,
      items: unwrap(items).map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        link: n.link,
        read: !!n.read_at,
        createdAt: n.created_at,
      })),
    };
  }

  async markRead(user: AuthUser, ids?: string[]) {
    let q = this.supabase.admin.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', user.id).is('read_at', null);
    if (ids?.length) q = q.in('id', ids);
    unwrap(await q);
    return { ok: true };
  }
}

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('me/notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /** 30 dernières notifications + nombre de non lues. */
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.list(user);
  }

  /** Marque des notifications (ou toutes) comme lues. */
  @Post('read')
  read(@CurrentUser() user: AuthUser, @Body() dto: MarkReadDto) {
    return this.notifications.markRead(user, dto.ids);
  }
}

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
