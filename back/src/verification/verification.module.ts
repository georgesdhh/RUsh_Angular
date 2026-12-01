import {
  Body,
  Controller,
  Get,
  Injectable,
  Logger,
  Module,
  OnModuleDestroy,
  OnModuleInit,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser, Roles } from '../common/auth/decorators';
import { paginate, PaginationQueryDto, rangeOf } from '../common/dto/pagination.dto';
import { AppException } from '../common/errors/app.exception';
import { unwrap, unwrapOne } from '../common/errors/supabase-error.mapper';
import { MAX_UPLOAD_BYTES, validateUpload } from '../common/utils/file-validation';
import { trim } from '../common/utils/transforms';
import type { EnvironmentVariables } from '../config/env.validation';
import { NotificationsService } from '../notifications/notifications.module';
import { BUCKETS, SupabaseService } from '../supabase/supabase.service';

export class ListVerificationsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['pending', 'approved', 'rejected'])
  status: 'pending' | 'approved' | 'rejected' = 'pending';
}

export class ReviewVerificationDto {
  @IsIn(['approved', 'rejected'])
  status: 'approved' | 'rejected';

  /** Motif affiché à l'étudiant en cas de refus */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

interface VerificationRow {
  id: string;
  user_id: string;
  method: 'email_domain' | 'document';
  document_path: string | null;
  status: 'pending' | 'approved' | 'rejected';
  review_note: string | null;
  created_at: string;
  reviewed_at: string | null;
  user?: { username: string | null; display_name: string | null } | null;
}

const toVerification = (v: VerificationRow) => ({
  id: v.id,
  method: v.method,
  status: v.status,
  note: v.review_note,
  createdAt: v.created_at,
  reviewedAt: v.reviewed_at,
});

@Injectable()
export class VerificationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('StudentVerification');
  private timer: ReturnType<typeof setInterval> | undefined;
  private sweeping = false;

  constructor(
    private readonly supabase: SupabaseService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  private get autoDelaySeconds(): number {
    return this.config.get('STUDENT_AUTO_VERIFY_SECONDS', { infer: true });
  }

  onModuleInit() {
    if (this.autoDelaySeconds <= 0 || process.env.NODE_ENV === 'test') return;
    // Balayage toutes les 10 s : les justificatifs en attente depuis plus de N secondes sont validés.
    this.timer = setInterval(() => void this.autoApproveDue(), 10_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Valide automatiquement les justificatifs envoyés il y a plus de STUDENT_AUTO_VERIFY_SECONDS. */
  async autoApproveDue(): Promise<number> {
    if (this.sweeping || this.autoDelaySeconds <= 0) return 0;
    this.sweeping = true;
    try {
      const before = new Date(Date.now() - this.autoDelaySeconds * 1000).toISOString();
      const { data, error } = await this.supabase.admin
        .from('student_verifications')
        .select('id')
        .eq('status', 'pending')
        .eq('method', 'document')
        .lte('created_at', before)
        .limit(50)
        .returns<{ id: string }[]>();
      if (error) {
        this.logger.warn(`Balayage impossible : ${error.message}`);
        return 0;
      }
      let done = 0;
      for (const v of data ?? []) {
        try {
          await this.decide(v.id, 'approved', 'Validé automatiquement', null);
          done++;
        } catch (e) {
          this.logger.warn(`Validation auto échouée pour ${v.id} : ${(e as Error).message}`);
        }
      }
      if (done) this.logger.log(`${done} justificatif(s) validé(s) automatiquement`);
      return done;
    } finally {
      this.sweeping = false;
    }
  }

  /** Applique une décision (admin ou automatique) et prévient l'étudiant. */
  private async decide(id: string, status: 'approved' | 'rejected', note: string | null, reviewerId: string | null) {
    const db = this.supabase.admin;
    const current = unwrapOne(await db.from('student_verifications').select('*').eq('id', id).maybeSingle<VerificationRow>());
    if (current.status !== 'pending') throw new AppException('CONFLICT', 'Cette demande a déjà été traitée.');

    // Condition sur le statut : évite une double décision (admin + validation auto au même moment).
    const row = unwrapOne(
      await db
        .from('student_verifications')
        .update({ status, review_note: note, reviewer_id: reviewerId, reviewed_at: new Date().toISOString() })
        .eq('id', id)
        .eq('status', 'pending')
        .select('*')
        .maybeSingle<VerificationRow>(),
    );
    unwrap(
      await db
        .from('profiles')
        .update({ student_status: status === 'approved' ? 'verified' : 'rejected' })
        .eq('id', current.user_id),
    );
    if (status === 'approved') {
      await this.notifications.notify(
        current.user_id,
        'student_verified',
        'Statut étudiant validé 🎓',
        'Ton justificatif a été accepté : tu peux signaler l’affluence, donner ton avis, gagner des points et utiliser les bons plans.',
        '/points',
      );
    } else {
      await this.notifications.notify(
        current.user_id,
        'student_rejected',
        'Justificatif refusé',
        note ? `Motif : ${note}. Tu peux renvoyer un document depuis ton profil.` : 'Tu peux renvoyer un document depuis ton profil.',
        '/profil',
      );
    }
    return toVerification(row);
  }

  async status(user: AuthUser) {
    const { data, error } = await this.supabase.admin
      .from('student_verifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .returns<VerificationRow[]>();
    const last = unwrap({ data, error })[0];
    const autoVerifyAt =
      last?.status === 'pending' && last.method === 'document' && this.autoDelaySeconds > 0
        ? new Date(new Date(last.created_at).getTime() + this.autoDelaySeconds * 1000).toISOString()
        : null;
    return { studentStatus: user.studentStatus, lastRequest: last ? toVerification(last) : null, autoVerifyAt };
  }

  /** Envoi d'un justificatif (carte étudiante, certificat de scolarité). */
  async submitDocument(user: AuthUser, file: Express.Multer.File | undefined) {
    if (user.studentStatus === 'verified') throw new AppException('ALREADY_VERIFIED');
    if (user.studentStatus === 'pending') throw new AppException('VERIFICATION_PENDING');
    const { mime, fileName } = validateUpload(file, ['image/jpeg', 'image/png', 'application/pdf']);
    const path = `${user.id}/${fileName}`;
    await this.supabase.upload(BUCKETS.studentProofs, path, (file as Express.Multer.File).buffer, mime);

    const db = this.supabase.admin;
    const row = unwrap(
      await db
        .from('student_verifications')
        .insert({ user_id: user.id, method: 'document', document_path: path, status: 'pending' })
        .select('*')
        .single<VerificationRow>(),
    );
    unwrap(await db.from('profiles').update({ student_status: 'pending' }).eq('id', user.id));
    if (this.autoDelaySeconds > 0) {
      // Validation pile au bout du délai (le balayage périodique rattrape les cas où le back a redémarré).
      setTimeout(() => void this.autoApproveDue(), this.autoDelaySeconds * 1000 + 500).unref?.();
    }
    return toVerification(row);
  }

  async list(q: ListVerificationsDto) {
    const [from, to] = rangeOf(q.page, q.limit);
    const { data, error, count } = await this.supabase.admin
      .from('student_verifications')
      .select('*, user:profiles!student_verifications_user_id_fkey(username, display_name)', { count: 'exact' })
      .eq('status', q.status)
      .order('created_at', { ascending: true })
      .range(from, to)
      .returns<VerificationRow[]>();
    const rows = unwrap({ data, error });
    const items = await Promise.all(
      rows.map(async (v) => ({
        ...toVerification(v),
        userId: v.user_id,
        userName: v.user?.display_name ?? v.user?.username ?? null,
        userEmail: (await this.supabase.admin.auth.admin.getUserById(v.user_id)).data.user?.email ?? null,
        // URL temporaire (10 min) : le bucket est privé
        documentUrl: v.document_path ? await this.supabase.signedUrl(BUCKETS.studentProofs, v.document_path, 600) : null,
      })),
    );
    return paginate(items, count ?? 0, q.page, q.limit);
  }

  review(admin: AuthUser, id: string, dto: ReviewVerificationDto) {
    return this.decide(id, dto.status, dto.note ?? null, admin.id);
  }
}

@ApiTags('student-verification')
@ApiBearerAuth()
@Controller()
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  /** Statut étudiant + dernière demande. (Un email universitaire connu est vérifié automatiquement à l'inscription.) */
  @Get('me/student-verification')
  status(@CurrentUser() user: AuthUser) {
    return this.verification.status(user);
  }

  /** Envoi d'un justificatif (multipart, champ "document", JPEG/PNG/PDF, 5 Mo max). */
  @Post('me/student-verification')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['document'], properties: { document: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('document', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  submit(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.verification.submitDocument(user, file);
  }

  @Roles('admin')
  @Get('admin/student-verifications')
  list(@Query() q: ListVerificationsDto) {
    return this.verification.list(q);
  }

  @Roles('admin')
  @Patch('admin/student-verifications/:id')
  review(@CurrentUser() admin: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewVerificationDto) {
    return this.verification.review(admin, id, dto);
  }
}

@Module({
  controllers: [VerificationController],
  providers: [VerificationService],
})
export class VerificationModule {}
