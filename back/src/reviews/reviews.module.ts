import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser, Public, VerifiedStudent } from '../common/auth/decorators';
import { paginate, PaginationQueryDto, rangeOf } from '../common/dto/pagination.dto';
import { AppException } from '../common/errors/app.exception';
import { unwrap, unwrapOne } from '../common/errors/supabase-error.mapper';
import { trim } from '../common/utils/transforms';
import type { EnvironmentVariables } from '../config/env.validation';
import { SupabaseService } from '../supabase/supabase.service';

export class CreateReviewDto {
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class UpdateReviewDto extends PartialType(CreateReviewDto) {}

export class ListReviewsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['recent', 'rating_desc', 'rating_asc'])
  sort: 'recent' | 'rating_desc' | 'rating_asc' = 'recent';
}

interface ReviewRow {
  id: string;
  place_id: string;
  user_id: string;
  rating: number;
  comment: string | null;
  created_at: string;
  updated_at: string;
  author?: { username: string | null; display_name: string | null } | null;
}

const toReview = (r: ReviewRow, me?: AuthUser) => ({
  id: r.id,
  placeId: r.place_id,
  rating: r.rating,
  comment: r.comment,
  author: { name: r.author?.display_name ?? r.author?.username ?? 'Étudiant RUsh', username: r.author?.username ?? null },
  isMine: !!me && me.id === r.user_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

@Injectable()
export class ReviewsService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async list(placeId: string, q: ListReviewsDto, me?: AuthUser) {
    const [from, to] = rangeOf(q.page, q.limit);
    let query = this.supabase.admin
      .from('reviews')
      .select('*, author:profiles(username, display_name)', { count: 'exact' })
      .eq('place_id', placeId);
    query =
      q.sort === 'recent'
        ? query.order('created_at', { ascending: false })
        : query.order('rating', { ascending: q.sort === 'rating_asc' }).order('created_at', { ascending: false });
    const { data, error, count } = await query.range(from, to).returns<ReviewRow[]>();
    const rows = unwrap({ data, error });
    return paginate(rows.map((r) => toReview(r, me)), count ?? 0, q.page, q.limit);
  }

  async create(user: AuthUser, placeId: string, dto: CreateReviewDto) {
    const res = await this.supabase.rpc<{ review: ReviewRow; points_awarded: number }>('create_review', {
      p_user: user.id,
      p_place: placeId,
      p_rating: dto.rating,
      p_comment: dto.comment ?? null,
      p_points: this.config.get('POINTS_REVIEW', { infer: true }),
    });
    return { review: await this.findOne(res.review.id, user), pointsAwarded: res.points_awarded };
  }

  async findOne(id: string, me?: AuthUser) {
    const row = unwrapOne(
      await this.supabase.admin
        .from('reviews')
        .select('*, author:profiles(username, display_name)')
        .eq('id', id)
        .maybeSingle<ReviewRow>(),
    );
    return toReview(row, me);
  }

  private async assertAuthor(user: AuthUser, id: string, allowAdmin: boolean) {
    const row = unwrapOne(
      await this.supabase.admin.from('reviews').select('user_id').eq('id', id).maybeSingle<{ user_id: string }>(),
    );
    if (row.user_id !== user.id && !(allowAdmin && user.role === 'admin')) throw new AppException('FORBIDDEN');
  }

  async update(user: AuthUser, id: string, dto: UpdateReviewDto) {
    await this.assertAuthor(user, id, false);
    const patch: Partial<ReviewRow> = {};
    if (dto.rating !== undefined) patch.rating = dto.rating;
    if (dto.comment !== undefined) patch.comment = dto.comment || null;
    if (Object.keys(patch).length) unwrap(await this.supabase.admin.from('reviews').update(patch).eq('id', id));
    return this.findOne(id, user);
  }

  /** L'auteur ou un admin (modération). Les points déjà gagnés ne sont pas retirés. */
  async remove(user: AuthUser, id: string) {
    await this.assertAuthor(user, id, true);
    unwrap(await this.supabase.admin.from('reviews').delete().eq('id', id));
  }
}

@ApiTags('reviews')
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Public()
  @Get('places/:id/reviews')
  list(@Param('id', ParseUUIDPipe) id: string, @Query() q: ListReviewsDto, @CurrentUser() me?: AuthUser) {
    return this.reviews.list(id, q, me);
  }

  /** 1 avis par lieu et par étudiant vérifié (+10 pts au premier avis). 409 ALREADY_REVIEWED sinon. */
  @ApiBearerAuth()
  @VerifiedStudent()
  @Post('places/:id/reviews')
  create(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateReviewDto) {
    return this.reviews.create(user, id, dto);
  }

  @ApiBearerAuth()
  @Patch('reviews/:id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateReviewDto) {
    return this.reviews.update(user, id, dto);
  }

  @ApiBearerAuth()
  @Delete('reviews/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.reviews.remove(user, id);
  }
}

@Module({
  controllers: [ReviewsController],
  providers: [ReviewsService],
})
export class ReviewsModule {}
