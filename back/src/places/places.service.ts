import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types';
import { paginate } from '../common/dto/pagination.dto';
import { AppException } from '../common/errors/app.exception';
import { unwrap, unwrapOne } from '../common/errors/supabase-error.mapper';
import { validateUpload } from '../common/utils/file-validation';
import { HoursRow, hasEvening, parisNow, rangesFor, toHHMM } from '../common/utils/hours';
import type { UploadedFileLike } from '../common/utils/file-validation';
import { BUCKETS, SupabaseService } from '../supabase/supabase.service';
import { CreatePlaceDto, PhotoUploadDto, SetOpeningHoursDto, UpdatePlaceDto, UpsertMenuDto } from './dto/place-write.dto';
import { SearchPlacesDto, SuggestionsQueryDto } from './dto/search-places.dto';
import { crowdSnapshot, PlaceSummary, SearchPlaceRow, toPlaceSummary } from './place.mapper';

export type PlaceSummaryWithMenu = PlaceSummary & {
  hoursToday: { opensAt: string; closesAt: string }[];
  openEvening: boolean;
  todayMenu: { date: string; starter: string | null; main: string | null; dessert: string | null; source: string } | null;
};

/** Date YYYY-MM-DD décalée de n jours (calcul en UTC : pas de souci de changement d'heure). */
export const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Nombre de jours de menus renvoyés sur la fiche (aujourd'hui compris). */
const MENU_DAYS = 7;

/** Menu complet d'un service (matin / midi / soir), tel qu'importé du CROUS. */
export type MenuServices = { service: 'matin' | 'midi' | 'soir'; sections: { title: string; items: string[] }[] }[];
type MenuDetailRow = { menu_date: string; starter: string | null; main: string | null; dessert: string | null; services: MenuServices | null; source: string };
const toMenu = (m: MenuDetailRow) => ({
  date: m.menu_date,
  starter: m.starter,
  main: m.main,
  dessert: m.dessert,
  /** Menu détaillé par service (null pour un menu saisi à la main : seulement entrée / plat / dessert). */
  services: m.services,
  source: m.source,
});
import { buildSuggestions } from './suggestions';

export interface PlaceRow {
  id: string;
  campus_id: string | null;
  owner_id: string | null;
  kind: string;
  name: string;
  description: string | null;
  address: string;
  city: string;
  lat: number;
  lng: number;
  phone: string | null;
  website: string | null;
  price_level: number | null;
  diets: string[];
  is_partner: boolean;
  is_active: boolean;
  cover_photo_path: string | null;
  created_at: string;
  updated_at: string;
}

interface CrowdRow {
  occupancy: number | null;
  level: string | null;
  wait_minutes: number | null;
  report_count: number;
  last_report_at: string | null;
  last_reporter: string | null;
}

/** Date du jour à Paris au format YYYY-MM-DD */
export const parisToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());

const PUBLIC_OFFER_COLUMNS =
  'id, place_id, title, description, discount_label, diets, premium_only, starts_at, ends_at, max_redemptions, redemption_ttl_minutes, status';

@Injectable()
export class PlacesService {
  constructor(private readonly supabase: SupabaseService) {}

  private photoUrl = (path: string | null) => this.supabase.publicUrl(BUCKETS.placePhotos, path);

  // ---------------------------------------------------------------- Recherche
  async search(dto: SearchPlacesDto) {
    const hasGeo = dto.lat !== undefined && dto.lng !== undefined;
    if ((dto.lat === undefined) !== (dto.lng === undefined)) {
      throw new AppException('VALIDATION_ERROR', 'lat et lng doivent être fournis ensemble.');
    }
    if (!hasGeo && (dto.radiusKm !== undefined || dto.sort === 'distance')) {
      throw new AppException('VALIDATION_ERROR', 'radiusKm et sort=distance nécessitent lat et lng.');
    }

    const rows = await this.supabase.rpc<SearchPlaceRow[]>('search_places', {
      p_q: dto.q || null,
      p_kinds: dto.kind?.length ? dto.kind : null,
      p_campus: dto.campusId ?? null,
      p_price_max: dto.priceMax ?? null,
      p_diet: dto.diet ?? null,
      p_has_offer: dto.hasOffer ?? null,
      p_open_now: dto.openNow ?? null,
      p_lat: dto.lat ?? null,
      p_lng: dto.lng ?? null,
      p_radius_km: dto.radiusKm ?? null,
      p_sort: dto.sort,
      p_limit: dto.limit,
      p_offset: (dto.page - 1) * dto.limit,
    });
    const total = rows.length ? Number(rows[0].total_count) : 0;
    return paginate(
      await this.enrich(rows.map((r) => toPlaceSummary(r, this.photoUrl))),
      total,
      dto.page,
      dto.limit,
    );
  }

  // -------------------------------------------------------------- Suggestions
  async suggestions(dto: SuggestionsQueryDto, user?: AuthUser) {
    let lat = dto.lat;
    let lng = dto.lng;
    const campusId = dto.campusId ?? user?.campusId ?? undefined;
    if (lat === undefined || lng === undefined) {
      if (!campusId) {
        throw new AppException('VALIDATION_ERROR', 'Fournis lat/lng ou campusId (ou renseigne ton campus).');
      }
      const campus = unwrapOne(
        await this.supabase.admin.from('campuses').select('lat, lng').eq('id', campusId).maybeSingle<{ lat: number; lng: number }>(),
      );
      lat = campus.lat;
      lng = campus.lng;
    }

    const common = { p_lat: lat, p_lng: lng, p_sort: 'distance', p_offset: 0 };
    const [canteens, partners] = await Promise.all([
      this.supabase.rpc<SearchPlaceRow[]>('search_places', { ...common, p_kinds: ['ru', 'cafet'], p_radius_km: 2, p_limit: 10 }),
      this.supabase.rpc<SearchPlaceRow[]>('search_places', {
        ...common,
        p_kinds: ['restaurant', 'fast_food', 'coffee_shop', 'bakery'],
        p_radius_km: 0.6, // ≈ 7 min à pied
        p_has_offer: true,
        p_diet: dto.diet ?? null,
        p_limit: 10,
      }),
    ]);

    const [canteenList, partnerList] = await Promise.all([
      this.enrich(canteens.map((r) => toPlaceSummary(r, this.photoUrl))),
      this.enrich(partners.map((r) => toPlaceSummary(r, this.photoUrl))),
    ]);
    return { origin: { lat, lng }, ...buildSuggestions(canteenList, partnerList) };
  }

  /**
   * Ajoute aux résumés ce dont les listes du front ont besoin sans ouvrir chaque fiche :
   * le menu du jour et le prénom du dernier étudiant qui a signalé l'affluence.
   * 2 requêtes pour toute la liste (pas de N+1).
   */
  async enrich(list: PlaceSummary[]): Promise<PlaceSummaryWithMenu[]> {
    if (!list.length) return [];
    const ids = list.map((p) => p.id);
    const db = this.supabase.admin;
    const now = parisNow();
    const [menus, statuses, hours] = await Promise.all([
      db.from('menus').select('place_id, starter, main, dessert, source').in('place_id', ids).eq('menu_date', parisToday()),
      db.from('place_crowd_status').select('place_id, last_reporter, report_count').in('place_id', ids),
      db.from('place_opening_hours').select('place_id, weekday, opens_at, closes_at').in('place_id', ids).eq('weekday', now.weekday),
    ]);
    const hoursBy = new Map<string, HoursRow[]>();
    for (const h of (unwrap(hours) as HoursRow[]) ?? []) hoursBy.set(h.place_id, [...(hoursBy.get(h.place_id) ?? []), h]);
    type MenuRow = { place_id: string; starter: string | null; main: string | null; dessert: string | null; source: string };
    type StatusRow = { place_id: string; last_reporter: string | null; report_count: number };
    const menuBy = new Map((unwrap(menus) as MenuRow[]).map((m) => [m.place_id, m]));
    const statusBy = new Map((unwrap(statuses) as StatusRow[]).map((s) => [s.place_id, s]));
    return list.map((p) => {
      const m = menuBy.get(p.id);
      const st = statusBy.get(p.id);
      const ranges = rangesFor(hoursBy.get(p.id) ?? [], now.weekday);
      return {
        ...p,
        /** Plages d'ouverture d'aujourd'hui ([] = fermé aujourd'hui ; horaires inconnus si isOpen === null). */
        hoursToday: ranges.map(([o, c]) => ({ opensAt: toHHMM(o), closesAt: toHHMM(c) })),
        openEvening: hasEvening(ranges),
        crowd:
          p.crowd.occupancy === null
            ? p.crowd
            : { ...p.crowd, lastReporter: st?.last_reporter ?? null, reportCount: st?.report_count ?? 0 },
        todayMenu: m ? { date: parisToday(), starter: m.starter, main: m.main, dessert: m.dessert, source: m.source } : null,
      };
    });
  }

  // ------------------------------------------------------------------- Fiche
  async findRow(id: string): Promise<PlaceRow> {
    return unwrapOne(
      await this.supabase.admin.from('places').select('*').eq('id', id).maybeSingle<PlaceRow>(),
      'PLACE_NOT_FOUND',
    );
  }

  async detail(id: string) {
    const place = await this.findRow(id);
    if (!place.is_active) throw new AppException('PLACE_NOT_FOUND');
    const db = this.supabase.admin;

    const [hours, photos, menu, crowd, rating, offers, isOpen] = await Promise.all([
      db.from('place_opening_hours').select('weekday, opens_at, closes_at').eq('place_id', id).order('weekday').order('opens_at'),
      db.from('place_photos').select('id, storage_path, caption, position').eq('place_id', id).order('position'),
      db
        .from('menus')
        .select('menu_date, starter, main, dessert, services, source')
        .eq('place_id', id)
        .gte('menu_date', parisToday())
        .lt('menu_date', addDays(parisToday(), MENU_DAYS))
        .order('menu_date')
        .returns<MenuDetailRow[]>(),
      this.supabase.rpc<CrowdRow[]>('compute_place_crowd', { p_place: id, p_window_minutes: 30 }),
      this.supabase.rpc<{ average: number | null; count: number; distribution: Record<string, number> }[]>(
        'place_rating_summary',
        { p_place: id },
      ),
      db
        .from('offers')
        .select(PUBLIC_OFFER_COLUMNS)
        .eq('place_id', id)
        .eq('status', 'active')
        .lte('starts_at', new Date().toISOString())
        .or(`ends_at.is.null,ends_at.gt.${new Date().toISOString()}`),
      this.supabase.rpc<boolean | null>('is_place_open', { p_place: id }),
    ]);

    const c = isOpen === false ? undefined : crowd[0]; // fermé : pas d’affluence en direct
    const r = rating[0];
    return {
      id: place.id,
      campusId: place.campus_id,
      kind: place.kind,
      name: place.name,
      description: place.description,
      address: place.address,
      city: place.city,
      location: { lat: place.lat, lng: place.lng },
      contact: { phone: place.phone, website: place.website },
      priceLevel: place.price_level,
      diets: place.diets,
      isPartner: place.is_partner,
      coverPhotoUrl: this.photoUrl(place.cover_photo_path),
      isOpen,
      openingHours: unwrap(hours).map((h: { weekday: number; opens_at: string; closes_at: string }) => ({
        weekday: h.weekday,
        opensAt: h.opens_at.slice(0, 5),
        closesAt: h.closes_at.slice(0, 5),
      })),
      photos: unwrap(photos).map((p: { id: string; storage_path: string; caption: string | null; position: number }) => ({
        id: p.id,
        url: this.photoUrl(p.storage_path),
        caption: p.caption,
        position: p.position,
      })),
      todayMenu: ((m?: MenuDetailRow) => (m ? toMenu(m) : null))(unwrap(menu).find((m) => m.menu_date === parisToday())),
      /** Menus publiés d'aujourd'hui à J+6 (jours sans menu absents). */
      menus: unwrap(menu).map(toMenu),
      crowd: crowdSnapshot(c?.occupancy ?? null, c?.wait_minutes ?? null, c?.last_report_at ?? null, {
        reportCount: c?.report_count ?? 0,
        lastReporter: c?.last_reporter ?? null,
      }),
      rating: {
        average: r?.average === null || r?.average === undefined ? null : Number(r.average),
        count: r?.count ?? 0,
        distribution: r?.distribution ?? {},
      },
      offers: unwrap(offers).map(toPublicOffer),
      updatedAt: place.updated_at,
    };
  }

  // --------------------------------------------------------- Gestion (admin / partenaire)
  /** Admin : tout. Partenaire : seulement les fiches dont il est propriétaire. */
  async assertCanManage(user: AuthUser, placeId: string): Promise<PlaceRow> {
    const place = await this.findRow(placeId);
    if (user.role === 'admin') return place;
    if (user.role === 'partner' && place.owner_id === user.id) return place;
    throw new AppException('FORBIDDEN', 'Tu ne gères pas cet établissement.');
  }

  async create(dto: CreatePlaceDto) {
    const row = unwrap(
      await this.supabase.admin.from('places').insert(toPlaceRow(dto, true)).select('id').single<{ id: string }>(),
    );
    return this.detail(row.id);
  }

  async update(user: AuthUser, id: string, dto: UpdatePlaceDto) {
    await this.assertCanManage(user, id);
    const isAdmin = user.role === 'admin';
    if (!isAdmin && (dto.isPartner !== undefined || dto.ownerId !== undefined || dto.isActive !== undefined)) {
      throw new AppException('FORBIDDEN', 'isPartner, ownerId et isActive sont réservés aux admins.');
    }
    const patch = toPlaceRow(dto, isAdmin);
    if (isAdmin && dto.isActive !== undefined) patch.is_active = dto.isActive;
    if (Object.keys(patch).length) {
      unwrap(await this.supabase.admin.from('places').update(patch).eq('id', id));
    }
    return this.detail(id);
  }

  /** Suppression logique (la fiche disparaît du front, l'historique est conservé). */
  async deactivate(id: string) {
    await this.findRow(id);
    unwrap(await this.supabase.admin.from('places').update({ is_active: false }).eq('id', id));
  }

  async setOpeningHours(user: AuthUser, id: string, dto: SetOpeningHoursDto) {
    await this.assertCanManage(user, id);
    const db = this.supabase.admin;
    unwrap(await db.from('place_opening_hours').delete().eq('place_id', id));
    if (dto.slots.length) {
      unwrap(
        await db.from('place_opening_hours').insert(
          dto.slots.map((s) => ({ place_id: id, weekday: s.weekday, opens_at: s.opensAt, closes_at: s.closesAt })),
        ),
      );
    }
    return (await this.detail(id)).openingHours;
  }

  async upsertMenu(user: AuthUser, id: string, date: string, dto: UpsertMenuDto) {
    await this.assertCanManage(user, id);
    const row = unwrap(
      await this.supabase.admin
        .from('menus')
        .upsert(
          // Saisi à la main : prioritaire, jamais écrasé par l'import CROUS.
          { place_id: id, menu_date: date, starter: dto.starter ?? null, main: dto.main ?? null, dessert: dto.dessert ?? null, services: null, source: 'manual' },
          { onConflict: 'place_id,menu_date' },
        )
        .select('menu_date, starter, main, dessert, services, source')
        .single<MenuDetailRow>(),
    );
    return toMenu(row);
  }

  async addPhoto(user: AuthUser, id: string, file: UploadedFileLike | undefined, dto: PhotoUploadDto) {
    await this.assertCanManage(user, id);
    const { mime, fileName } = validateUpload(file, ['image/jpeg', 'image/png', 'image/webp']);
    const path = `${id}/${fileName}`;
    await this.supabase.upload(BUCKETS.placePhotos, path, (file as UploadedFileLike).buffer, mime);

    const db = this.supabase.admin;
    const { count } = await db.from('place_photos').select('id', { count: 'exact', head: true }).eq('place_id', id);
    const photo = unwrap(
      await db
        .from('place_photos')
        .insert({ place_id: id, storage_path: path, caption: dto.caption ?? null, position: count ?? 0, uploaded_by: user.id })
        .select('id, storage_path, caption, position')
        .single<{ id: string; storage_path: string; caption: string | null; position: number }>(),
    );
    if (dto.cover) unwrap(await db.from('places').update({ cover_photo_path: path }).eq('id', id));
    return { id: photo.id, url: this.photoUrl(photo.storage_path), caption: photo.caption, position: photo.position };
  }

  async removePhoto(user: AuthUser, id: string, photoId: string) {
    const place = await this.assertCanManage(user, id);
    const db = this.supabase.admin;
    const photo = unwrapOne(
      await db.from('place_photos').select('id, storage_path').eq('id', photoId).eq('place_id', id).maybeSingle<{ id: string; storage_path: string }>(),
    );
    unwrap(await db.from('place_photos').delete().eq('id', photoId));
    if (place.cover_photo_path === photo.storage_path) {
      unwrap(await db.from('places').update({ cover_photo_path: null }).eq('id', id));
    }
    await this.supabase.remove(BUCKETS.placePhotos, [photo.storage_path]);
  }
}

export function toPublicOffer(o: {
  id: string;
  place_id: string;
  title: string;
  description: string | null;
  discount_label: string;
  diets: string[];
  premium_only: boolean;
  starts_at: string;
  ends_at: string | null;
  max_redemptions?: number | null;
  redemption_ttl_minutes: number;
  status?: string;
}) {
  return {
    id: o.id,
    placeId: o.place_id,
    title: o.title,
    description: o.description,
    discountLabel: o.discount_label,
    diets: o.diets,
    premiumOnly: o.premium_only,
    startsAt: o.starts_at,
    endsAt: o.ends_at,
    codeValidityMinutes: o.redemption_ttl_minutes,
  };
}

function toPlaceRow(dto: UpdatePlaceDto, isAdmin: boolean): Partial<PlaceRow> {
  const row: Partial<PlaceRow> = {};
  if (dto.kind !== undefined) row.kind = dto.kind;
  if (dto.name !== undefined) row.name = dto.name;
  if (dto.description !== undefined) row.description = dto.description;
  if (dto.address !== undefined) row.address = dto.address;
  if (dto.city !== undefined) row.city = dto.city;
  if (dto.lat !== undefined) row.lat = dto.lat;
  if (dto.lng !== undefined) row.lng = dto.lng;
  if (dto.campusId !== undefined) row.campus_id = dto.campusId;
  if (dto.phone !== undefined) row.phone = dto.phone;
  if (dto.website !== undefined) row.website = dto.website;
  if (dto.priceLevel !== undefined) row.price_level = dto.priceLevel;
  if (dto.diets !== undefined) row.diets = [...new Set(dto.diets)];
  if (isAdmin && dto.isPartner !== undefined) row.is_partner = dto.isPartner;
  if (isAdmin && dto.ownerId !== undefined) row.owner_id = dto.ownerId;
  return row;
}
