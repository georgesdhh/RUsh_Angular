import { Body, Controller, Get, Injectable, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser, Public } from '../common/auth/decorators';
import { AppException } from '../common/errors/app.exception';
import { unwrap } from '../common/errors/supabase-error.mapper';
import { NotificationsService } from '../notifications/notifications.module';
import { SupabaseService } from '../supabase/supabase.service';

/**
 * Pass Premium — PAIEMENT FICTIF (projet étudiant) : aucune carte n'est débitée et aucune donnée
 * bancaire n'est conservée (seulement les 4 derniers chiffres). En production, passer par Stripe
 * Checkout : le numéro de carte ne doit jamais transiter par notre serveur.
 */
export const PLANS = {
  monthly: { id: 'monthly', label: 'Mensuel', priceCents: 49, period: 'mois', description: 'Sans engagement' },
  yearly: { id: 'yearly', label: 'Annuel', priceCents: 199, period: 'an', description: 'Soit 0,17 € par mois' },
} as const;
export type PlanId = keyof typeof PLANS;

/** Carte de test toujours refusée (comme chez Stripe). */
const DECLINED_TEST_CARD = '4000000000000002';

const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() || undefined : value);
const digits = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value);

export class QuoteDto {
  @IsIn(Object.keys(PLANS))
  plan: PlanId;

  @IsOptional()
  @Transform(upper)
  @IsString()
  @Matches(/^[A-Z0-9_-]{3,30}$/, { message: 'Code promo invalide.' })
  promoCode?: string;
}

export class CheckoutDto extends QuoteDto {
  @Transform(digits)
  @Matches(/^\d{13,19}$/, { message: 'Numéro de carte invalide.' })
  cardNumber: string;

  /** MM/AA */
  @Matches(/^(0[1-9]|1[0-2])\/\d{2}$/, { message: 'Date d’expiration au format MM/AA.' })
  expiry: string;

  @Matches(/^\d{3,4}$/, { message: 'Cryptogramme invalide.' })
  cvc: string;

  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(80)
  holder: string;
}

interface PromoRow {
  code: string;
  description: string | null;
  percent_off: number;
  owner_id: string | null;
  max_uses: number | null;
  uses: number;
  expires_at: string | null;
  active: boolean;
}

function luhnOk(num: string): boolean {
  let sum = 0;
  for (let i = 0; i < num.length; i++) {
    let d = Number(num[num.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

function brandOf(num: string): string {
  if (/^4/.test(num)) return 'visa';
  if (/^(5[1-5]|2[2-7])/.test(num)) return 'mastercard';
  if (/^3[47]/.test(num)) return 'amex';
  return 'carte';
}

@Injectable()
export class BillingService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly notifications: NotificationsService,
  ) {}

  plans() {
    return Object.values(PLANS);
  }

  private async promo(user: AuthUser, code: string): Promise<PromoRow> {
    const { data } = await this.supabase.admin.from('promo_codes').select('*').eq('code', code).maybeSingle<PromoRow>();
    const ok =
      !!data &&
      data.active &&
      (!data.expires_at || new Date(data.expires_at).getTime() > Date.now()) &&
      (data.max_uses === null || data.uses < data.max_uses) &&
      (!data.owner_id || data.owner_id === user.id);
    if (!ok) throw new AppException('INVALID_PROMO_CODE');
    return data;
  }

  /** Prix final avec le code promo (sans le consommer). */
  async quote(user: AuthUser, dto: QuoteDto) {
    const plan = PLANS[dto.plan];
    const promo = dto.promoCode ? await this.promo(user, dto.promoCode) : null;
    const amount = promo ? Math.round((plan.priceCents * (100 - promo.percent_off)) / 100) : plan.priceCents;
    return {
      plan: plan.id,
      originalCents: plan.priceCents,
      amountCents: amount,
      promo: promo ? { code: promo.code, percentOff: promo.percent_off, description: promo.description } : null,
    };
  }

  async checkout(user: AuthUser, dto: CheckoutDto) {
    const plan = PLANS[dto.plan];
    const [mm, yy] = dto.expiry.split('/').map(Number);
    const endOfMonth = new Date(2000 + yy, mm, 1).getTime();
    if (endOfMonth <= Date.now()) throw new AppException('VALIDATION_ERROR', 'Ta carte est expirée.');
    if (!luhnOk(dto.cardNumber)) throw new AppException('VALIDATION_ERROR', 'Numéro de carte invalide.');

    // Le code est validé avant le « débit » pour ne pas refuser la carte pour rien.
    const quote = await this.quote(user, dto);
    if (dto.cardNumber === DECLINED_TEST_CARD) throw new AppException('PAYMENT_DECLINED');

    const rows = await this.supabase.rpc<{ payment_id: string; amount_cents: number; percent_off: number; premium_until: string }[]>(
      'activate_premium',
      {
        p_user: user.id,
        p_plan: plan.id,
        p_original_cents: plan.priceCents,
        p_promo: quote.promo?.code ?? null,
        p_last4: dto.cardNumber.slice(-4),
        p_brand: brandOf(dto.cardNumber),
      },
    );
    const r = rows[0];
    const until = new Date(r.premium_until).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    await this.notifications.notify(
      user.id,
      'premium_activated',
      'Pass Premium activé ⚡',
      `Merci ! Tous les codes promo des Plans B sont débloqués jusqu’au ${until}.`,
      '/plans-b',
    );
    return {
      paymentId: r.payment_id,
      plan: plan.id,
      amountCents: r.amount_cents,
      percentOff: r.percent_off,
      premiumUntil: r.premium_until,
      cardLast4: dto.cardNumber.slice(-4),
    };
  }

  async history(user: AuthUser) {
    const { data, error } = await this.supabase.admin
      .from('payments')
      .select('id, plan, original_cents, amount_cents, promo_code, card_last4, card_brand, premium_until, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20);
    return unwrap({ data, error }).map((p) => ({
      id: p.id as string,
      plan: p.plan as PlanId,
      originalCents: p.original_cents as number,
      amountCents: p.amount_cents as number,
      promoCode: p.promo_code as string | null,
      card: p.card_last4 ? `${p.card_brand} •••• ${p.card_last4}` : null,
      premiumUntil: p.premium_until as string,
      createdAt: p.created_at as string,
    }));
  }
}

@ApiTags('billing')
@Controller()
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Public()
  @Get('billing/plans')
  plans() {
    return this.billing.plans();
  }

  /** Vérifie un code promo et calcule le prix (sans rien débiter). */
  @ApiBearerAuth()
  @Post('billing/quote')
  quote(@CurrentUser() user: AuthUser, @Body() dto: QuoteDto) {
    return this.billing.quote(user, dto);
  }

  /** Paiement FICTIF : carte 4242 4242 4242 4242 acceptée, 4000 0000 0000 0002 refusée. */
  @ApiBearerAuth()
  @Post('billing/checkout')
  checkout(@CurrentUser() user: AuthUser, @Body() dto: CheckoutDto) {
    return this.billing.checkout(user, dto);
  }

  @ApiBearerAuth()
  @Get('me/payments')
  history(@CurrentUser() user: AuthUser) {
    return this.billing.history(user);
  }
}

@Module({
  controllers: [BillingController],
  providers: [BillingService],
})
export class BillingModule {}
