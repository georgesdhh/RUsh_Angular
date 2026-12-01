import { DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { createObserveModule } from '@nestjs/observe';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './admin/admin.module';
import { FavoritesModule } from './favorites/favorites.module';
import { AppController } from './app.controller';
import { BillingModule } from './billing/billing.module';
import { CampusesModule } from './campuses/campuses.module';
import { RolesGuard } from './common/auth/roles.guard';
import { SupabaseAuthGuard } from './common/auth/supabase-auth.guard';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { validateEnv } from './config/env.validation';
import { CrowdModule } from './crowd/crowd.module';
import { CrowdSimulationModule } from './demo/crowd-simulation.module';
import { IssuesModule } from './issues/issues.module';
import { MeModule } from './me/me.module';
import { CrousMenusModule } from './menus/crous-menus.module';
import { OffersModule } from './offers/offers.module';
import { PlacesModule } from './places/places.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PointsModule } from './points/points.module';
import { ReviewsModule } from './reviews/reviews.module';
import { RewardsModule } from './rewards/rewards.module';
import { TravelModule } from './travel/travel.module';
import { SupabaseModule } from './supabase/supabase.module';
import { VerificationModule } from './verification/verification.module';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

/** Observe n'est activé que si les clés sont fournies (sinon le back démarre sans). */
export const observeEnabled = () => !!process.env.OBSERVE_APP_KEY && !!process.env.OBSERVE_APP_SECRET;

const optionalModules: DynamicModule[] = observeEnabled()
  ? [
      ObserveModule.forRoot({
        appKey: process.env.OBSERVE_APP_KEY as string,
        appSecret: process.env.OBSERVE_APP_SECRET as string,
        serviceId: 'back',
      }),
    ]
  : [];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv, cache: true }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 120) }]),
    ...optionalModules,
    SupabaseModule,
    NotificationsModule,
    CampusesModule,
    MeModule,
    PlacesModule,
    CrowdModule,
    IssuesModule,
    FavoritesModule,
    ReviewsModule,
    PointsModule,
    OffersModule,
    VerificationModule,
    AdminModule,
    BillingModule,
    RewardsModule,
    CrowdSimulationModule,
    TravelModule,
    CrousMenusModule,
  ],
  controllers: [AppController],
  providers: [
    // Ordre : limitation de débit → authentification → rôles
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: SupabaseAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
