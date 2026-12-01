import { Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser, Public } from '../common/auth/decorators';
import { unwrap } from '../common/errors/supabase-error.mapper';
import { NotificationsService } from '../notifications/notifications.module';
import { SupabaseService } from '../supabase/supabase.service';

interface RewardRow {
  id: string;
  kind: 'premium_discount' | 'partner_code';
  title: string;
  description: string | null;
  emoji: string | null;
  points_cost: number;
  percent_off: number | null;
  partner_name: string | null;
  stock: number | null;
}

const toReward = (r: RewardRow) => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  description: r.description,
  emoji: r.emoji,
  pointsCost: r.points_cost,
  percentOff: r.percent_off,
  partnerName: r.partner_name,
  stock: r.stock,
});

@Injectable()
export class RewardsService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly notifications: NotificationsService,
  ) {}

  async list() {
    const { data, error } = await this.supabase.admin
      .from('rewards')
      .select('id, kind, title, description, emoji, points_cost, percent_off, partner_name, stock')
      .eq('active', true)
      .order('position')
      .returns<RewardRow[]>();
    return unwrap({ data, error }).map(toReward);
  }

  async purchase(user: AuthUser, rewardId: string) {
    await this.supabase.rpc('release_pending_points', { p_user: user.id });
    const rows = await this.supabase.rpc<{ purchase_id: string; code: string; balance: number }[]>('purchase_reward', {
      p_user: user.id,
      p_reward: rewardId,
    });
    const r = rows[0];
    const { data: reward } = await this.supabase.admin.from('rewards').select('*').eq('id', rewardId).maybeSingle<RewardRow>();
    if (reward) {
      await this.notifications.notify(
        user.id,
        'reward_purchased',
        `${reward.emoji ?? '🎁'} ${reward.title} débloqué`,
        reward.kind === 'premium_discount'
          ? `Ton code ${r.code} est à saisir au paiement du Pass Premium (valable 90 jours).`
          : `Ton code ${r.code} est à présenter en caisse.`,
        '/boutique',
      );
    }
    return { purchaseId: r.purchase_id, code: r.code, balance: r.balance, reward: reward ? toReward(reward) : null };
  }

  async mine(user: AuthUser) {
    const { data, error } = await this.supabase.admin
      .from('reward_purchases')
      .select('id, code, points_spent, used_at, created_at, reward:rewards(id, kind, title, description, emoji, points_cost, percent_off, partner_name, stock)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);
    const rows = unwrap({ data, error }) as unknown as {
      id: string;
      code: string;
      points_spent: number;
      used_at: string | null;
      created_at: string;
      reward: RewardRow | null;
    }[];
    return rows.map((p) => ({
      id: p.id,
      code: p.code,
      pointsSpent: p.points_spent,
      used: !!p.used_at,
      usedAt: p.used_at,
      createdAt: p.created_at,
      reward: p.reward ? toReward(p.reward) : null,
    }));
  }
}

@ApiTags('rewards')
@Controller()
export class RewardsController {
  constructor(private readonly rewards: RewardsService) {}

  /** Catalogue de la boutique (codes achetables avec des points). */
  @Public()
  @Get('rewards')
  list() {
    return this.rewards.list();
  }

  /** Achète une récompense : débite les points et renvoie le code personnel. 422 NOT_ENOUGH_POINTS si solde insuffisant. */
  @ApiBearerAuth()
  @Post('rewards/:id/purchase')
  purchase(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.rewards.purchase(user, id);
  }

  /** Mes codes achetés. */
  @ApiBearerAuth()
  @Get('me/rewards')
  mine(@CurrentUser() user: AuthUser) {
    return this.rewards.mine(user);
  }
}

@Module({
  controllers: [RewardsController],
  providers: [RewardsService],
})
export class RewardsModule {}
