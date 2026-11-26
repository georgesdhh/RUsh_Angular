import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { Public } from '../common/auth/decorators';
import { unwrap } from '../common/errors/supabase-error.mapper';
import { trim } from '../common/utils/transforms';
import { SupabaseService } from '../supabase/supabase.service';

export class CampusQueryDto {
  /** Recherche sur le nom du campus ou la ville */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  q?: string;
}

interface CampusRow {
  id: string;
  name: string;
  city: string;
  lat: number;
  lng: number;
  university: { id: string; name: string } | null;
}

@Injectable()
export class CampusesService {
  constructor(private readonly supabase: SupabaseService) {}

  async list(q?: string) {
    let query = this.supabase.admin
      .from('campuses')
      .select('id, name, city, lat, lng, university:universities(id, name)')
      .order('name');
    if (q) {
      const safe = q.replace(/[%_,()]/g, ' ');
      query = query.or(`name.ilike.%${safe}%,city.ilike.%${safe}%`);
    }
    const rows = unwrap(await query.returns<CampusRow[]>());
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      city: c.city,
      location: { lat: c.lat, lng: c.lng },
      university: c.university,
    }));
  }
}

@ApiTags('campuses')
@Controller('campuses')
export class CampusesController {
  constructor(private readonly campuses: CampusesService) {}

  /** Liste des campus (inscription, filtre de recherche). */
  @Public()
  @Get()
  list(@Query() query: CampusQueryDto) {
    return this.campuses.list(query.q);
  }
}

@Module({
  controllers: [CampusesController],
  providers: [CampusesService],
  exports: [CampusesService],
})
export class CampusesModule {}
