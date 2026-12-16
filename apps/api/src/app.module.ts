import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { AuthGuard } from './common/auth.guard';
import { RolesGuard } from './common/roles.guard';
import { DbModule } from './db/db.module';
import { DocumentsController } from './documents/documents.controller';
import { StorageModule } from './storage/storage.module';
import { HealthController } from './health/health.controller';
import { PaymentsController } from './payments/payments.controller';

@Module({
  imports: [DbModule, StorageModule, AuthModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }])],
  controllers: [HealthController, PaymentsController, DocumentsController],
  providers: [
    // Порядок важен: сначала кто вы (AuthGuard), потом что вам можно (RolesGuard)
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
