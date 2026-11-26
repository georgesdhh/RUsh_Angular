import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthUser } from '../common/auth/auth.types';
import { paginate, PaginationQueryDto, rangeOf } from '../common/dto/pagination.dto';
import { AppException } from '../common/errors/app.exception';
import { unwrap, unwrapOne } from '../common/errors/supabase-error.mapper';
import { walkMinutes } from '../common/utils/transforms';
import type { EnvironmentVariables } from '../config/env.validation';
import { PlacesService, toPublicOffer } from '../places/places.service';
import { BUCKETS, SupabaseService } from '../supabase/supabase.service';
import { CreateOfferDto, ListOffersDto, ManageOffersDto, UpdateOfferDto } from './offers.dto';

interface OfferRow {
  id: string;
  place_id: string;
  title: string;
  description: string | null;
  discount_label: string;
  code?: string;
  diets: string[];
  premium_only: boolean;
  starts_at: string;
  ends_at: string | null;
  max_redemptions: number | null;
  redemption_ttl_minutes: number;
  status: 'draft' | 'active' | 'archived';
  created_at: string;
  updated_at: string;
  place?: {
    id: string;
    name: string;
    kind: string;
    address: string;
    lat: number;
    lng: number;
    campus_id: string | null;
    cover_photo_path: string | null;
  } | null;
}

const PUBLIC_COLUMNS =
  'id, place_id, title, description, discount_label, diets, premium_only, starts_at, ends_at, max_redemptions, redemption_ttl_minutes, status, created_at, updated_at';
const PLACE_EMBED = 'place:places!inner(id, name, kind, address, lat, lng, campus_id, cover_photo_path, is_active)';

const haversineM = (lat1: number, lng1: number, lat2: number, lng2: number) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(a)));
};

@Injectable()
export class OffersService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly places: PlacesService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  private toOffer(o: OfferRow, me?: AuthUser, origin?: { lat: number; lng: number }) {
    const distanceM = origin && o.place ? haversineM(origin.lat, origin.lng, o.place.lat, o.place.lng) : null;
    return {
      ...toPublicOffer(o),
      locked: o.premium_only && !me?.isPremium,
      place: o.place
        ? {
            id: o.place.id,
            name: o.place.name,
            kind: o.place.kind,
            address: o.place.address,
            location: { lat: o.place.lat, lng: o.place.lng },
            coverPhotoUrl: this.supabase.publicUrl(BUCKETS.placePhotos, o.place.cover_photo_path),
          }
        : null,
      distanceM,
      walkMinutes: walkMinutes(distanceM),
    };
  }

  // ------------------------------------------------------------ Lecture publique
  async list(q: ListOffersDto, me?: AuthUser) {
    if ((q.lat === undefined) !== (q.lng === undefined)) {
      throw new AppException('VALIDATION_ERROR', 'lat et lng doivent être fournis ensemble.');
    }
    const now = new Date().toISOString();
    let query = this.supabase.admin
      .from('offers')
      .select(`${PUBLIC_COLUMNS}, ${PLACE_EMBED}`, { count: 'exact' })
      .eq('status', 'active')
      .eq('place.is_active', true)
      .lte('starts_at', now)
      .or(`ends_at.is.null,ends_at.gt.${now}`);
    if (q.placeId) query = query.eq('place_id', q.placeId);
    if (q.campusId) query = query.eq('place.campus_id', q.campusId);
    if (q.diet) query = query.contains('diets', [q.diet]);
    if (q.premiumOnly !== undefined) query = query.eq('premium_only', q.premiumOnly);

    const origin = q.lat !== undefined && q.lng !== undefined ? { lat: q.lat, lng: q.lng } : undefined;
    if (!origin) {
      const [from, to] = rangeOf(q.page, q.limit);
      const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to).returns<OfferRow[]>();
      return paginate(unwrap({ data, error }).map((o) => this.toOffer(o, me)), count ?? 0, q.page, q.limit);
    }

    // Tri par distance : fait côté API (volume limité à l'échelle d'une ville)
    const { data, error } = await query.limit(500).returns<OfferRow[]>();
    const all = unwrap({ data, error })
      .map((o) => this.toOffer(o, me, origin))
      .sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0));
    const [from] = rangeOf(q.page, q.limit);
    return paginate(all.slice(from, from + q.limit), all.length, q.page, q.limit);
  }

  async get(id: string, me?: AuthUser) {
    const now = Date.now();
    const o = unwrapOne(
      await this.supabase.admin.from('offers').select(`${PUBLIC_COLUMNS}, ${PLACE_EMBED}`).eq('id', id).maybeSingle<OfferRow>(),
      'OFFER_NOT_FOUND',
    );
    const active =
      o.status === 'active' && Date.parse(o.starts_at) <= now && (!o.ends_at || Date.parse(o.ends_at) > now);
    if (!active) throw new AppException('OFFER_NOT_FOUND');
    return this.toOffer(o, me);
  }

  // ------------------------------------------------------------ Utilisation
  async redeem(user: AuthUser, id: string) {
    const r = await this.supabase.rpc<{
      redemption_id: string;
      code: string;
      revealed_at: string;
      expires_at: string;
      already_redeemed: boolean;
      points_awarded: number;
    }>('redeem_offer', { p_user: user.id, p_offer: id, p_points: this.config.get('POINTS_OFFER_REDEEMED', { infer: true }) });
    return {
      redemptionId: r.redemption_id,
      code: r.code,
      revealedAt: r.revealed_at,
      expiresAt: r.expires_at,
      alreadyRedeemed: r.already_redeemed,
      pointsAwarded: r.points_awarded,
    };
  }

  async myRedemptions(user: AuthUser, q: PaginationQueryDto) {
    const [from, to] = rangeOf(q.page, q.limit);
    const { data, error, count } = await this.supabase.admin
      .from('offer_redemptions')
      .select('id, revealed_at, expires_at, offer:offers(id, title, discount_label, code, place:places(id, name))', {
        count: 'exact',
      })
      .eq('user_id', user.id)
      .order('revealed_at', { ascending: false })
      .range(from, to)
      .returns<
        {
          id: string;
          revealed_at: string;
          expires_at: string;
          offer: { id: string; title: string; discount_label: string; code: string; place: { id: string; name: string } | null } | null;
        }[]
      >();
    const now = Date.now();
    return paginate(
      unwrap({ data, error }).map((r) => {
        const valid = Date.parse(r.expires_at) > now;
        return {
          id: r.id,
          revealedAt: r.revealed_at,
          expiresAt: r.expires_at,
          isValid: valid,
          code: valid ? (r.offer?.code ?? null) : null,
          offer: r.offer ? { id: r.offer.id, title: r.offer.title, discountLabel: r.offer.discount_label } : null,
          place: r.offer?.place ?? null,
        };
      }),
      count ?? 0,
      q.page,
      q.limit,
    );
  }

  // ------------------------------------------------------------ Gestion (partenaire / admin)
  private toManaged(o: OfferRow, redemptions: number) {
    return {
      ...toPublicOffer(o),
      code: o.code,
      status: o.status,
      maxRedemptions: o.max_redemptions,
      redemptions,
      createdAt: o.created_at,
      updatedAt: o.updated_at,
    };
  }

  private async redemptionCounts(ids: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (!ids.length) return counts;
    const rows = unwrap(
      await this.supabase.admin.from('offer_redemptions').select('offer_id').in('offer_id', ids),
    ) as { offer_id: string }[];
    for (const r of rows) counts.set(r.offer_id, (counts.get(r.offer_id) ?? 0) + 1);
    return counts;
  }

  async manageList(user: AuthUser, q: ManageOffersDto) {
    const db = this.supabase.admin;
    let query = db.from('offers').select('*', { count: 'exact' });
    if (user.role !== 'admin') {
      const owned = unwrap(await db.from('places').select('id').eq('owner_id', user.id)) as { id: string }[];
      if (!owned.length) return paginate([], 0, q.page, q.limit);
      query = query.in(
        'place_id',
        owned.map((p) => p.id),
      );
    }
    if (q.placeId) query = query.eq('place_id', q.placeId);
    if (q.status) query = query.eq('status', q.status);
    const [from, to] = rangeOf(q.page, q.limit);
    const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to).returns<OfferRow[]>();
    const rows = unwrap({ data, error });
    const counts = await this.redemptionCounts(rows.map((r) => r.id));
    return paginate(rows.map((r) => this.toManaged(r, counts.get(r.id) ?? 0)), count ?? 0, q.page, q.limit);
  }

  private assertDates(startsAt?: string | null, endsAt?: string | null) {
    if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      throw new AppException('VALIDATION_ERROR', 'endsAt doit être après startsAt.');
    }
  }

  async create(user: AuthUser, dto: CreateOfferDto) {
    await this.places.assertCanManage(user, dto.placeId);
    this.assertDates(dto.startsAt, dto.endsAt);
    const row = unwrap(
      await this.supabase.admin
        .from('offers')
        .insert({
          place_id: dto.placeId,
          title: dto.title,
          description: dto.description ?? null,
          discount_label: dto.discountLabel,
          code: dto.code,
          diets: [...new Set(dto.diets ?? [])],
          premium_only: dto.premiumOnly ?? false,
          ...(dto.startsAt ? { starts_at: dto.startsAt } : {}),
          ends_at: dto.endsAt ?? null,
          max_redemptions: dto.maxRedemptions ?? null,
          redemption_ttl_minutes: dto.codeValidityMinutes ?? 90,
          status: dto.status ?? 'active',
          created_by: user.id,
        })
        .select('*')
        .single<OfferRow>(),
    );
    return this.toManaged(row, 0);
  }

  private async loadForManage(user: AuthUser, id: string) {
    const offer = unwrapOne(
      await this.supabase.admin.from('offers').select('*').eq('id', id).maybeSingle<OfferRow>(),
      'OFFER_NOT_FOUND',
    );
    await this.places.assertCanManage(user, offer.place_id);
    return offer;
  }

  async update(user: AuthUser, id: string, dto: UpdateOfferDto) {
    const current = await this.loadForManage(user, id);
    this.assertDates(dto.startsAt ?? current.starts_at, dto.endsAt ?? current.ends_at);
    const patch: Record<string, unknown> = {};
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.discountLabel !== undefined) patch.discount_label = dto.discountLabel;
    if (dto.code !== undefined) patch.code = dto.code;
    if (dto.diets !== undefined) patch.diets = [...new Set(dto.diets)];
    if (dto.premiumOnly !== undefined) patch.premium_only = dto.premiumOnly;
    if (dto.startsAt !== undefined) patch.starts_at = dto.startsAt;
    if (dto.endsAt !== undefined) patch.ends_at = dto.endsAt;
    if (dto.maxRedemptions !== undefined) patch.max_redemptions = dto.maxRedemptions;
    if (dto.codeValidityMinutes !== undefined) patch.redemption_ttl_minutes = dto.codeValidityMinutes;
    if (dto.status !== undefined) patch.status = dto.status;
    const row = Object.keys(patch).length
      ? unwrap(await this.supabase.admin.from('offers').update(patch).eq('id', id).select('*').single<OfferRow>())
      : current;
    const counts = await this.redemptionCounts([id]);
    return this.toManaged(row, counts.get(id) ?? 0);
  }

  /** Archive l'offre (les utilisations passées restent dans l'historique). */
  async archive(user: AuthUser, id: string) {
    await this.loadForManage(user, id);
    unwrap(await this.supabase.admin.from('offers').update({ status: 'archived' }).eq('id', id));
  }
}
