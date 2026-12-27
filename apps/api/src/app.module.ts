import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { GeminiService } from './ai/gemini.service';
import { AssistantController } from './assistant/assistant.controller';
import { AssistantService } from './assistant/assistant.service';
import { AssistantToolsService } from './assistant/assistant-tools.service';
import { AttendanceController } from './attendance/attendance.controller';
import { AttendanceService } from './attendance/attendance.service';
import { AuthModule } from './auth/auth.module';
import { AuthGuard } from './common/auth.guard';
import { PgErrorFilter } from './common/pg-error.filter';
import { RolesGuard } from './common/roles.guard';
import { CoursesController } from './courses/courses.controller';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { DbModule } from './db/db.module';
import { SiteDb } from './db/site-db';
import { DocumentsController } from './documents/documents.controller';
import { DocumentsService } from './documents/documents.service';
import { GroupsController } from './groups/groups.controller';
import { GroupsService } from './groups/groups.service';
import { LeadsController } from './leads/leads.controller';
import { LeadsService } from './leads/leads.service';
import { LessonsController } from './lessons/lessons.controller';
import { LessonsService } from './lessons/lessons.service';
import { McpController } from './mcp/mcp.controller';
import { ParentsController } from './parents/parents.controller';
import { ParentsService } from './parents/parents.service';
import { RoomsController } from './rooms/rooms.controller';
import { RoomsService } from './rooms/rooms.service';
import { SiteChatService } from './site/site-chat.service';
import { SiteController } from './site/site.controller';
import { StorageModule } from './storage/storage.module';
import { HealthController } from './health/health.controller';
import { BillingController } from './billing/billing.controller';
import { CronController } from './billing/cron.controller';
import { BillingService } from './billing/billing.service';
import { AbsenceNotifier } from './telegram/absence-notifier';
import { TelegramController } from './telegram/telegram.controller';
import { TelegramService } from './telegram/telegram.service';
import { TokensController } from './tokens/tokens.controller';
import { TokensService } from './tokens/tokens.service';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';

@Module({
  imports: [DbModule, StorageModule, AuthModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }])],
  controllers: [
    HealthController,
    BillingController,
    CronController,
    DashboardController,
    DocumentsController,
    UsersController,
    CoursesController,
    RoomsController,
    GroupsController,
    LessonsController,
    LeadsController,
    AttendanceController,
    AssistantController,
    SiteController,
    TokensController,
    McpController,
    ParentsController,
    TelegramController,
  ],
  providers: [
    GroupsService,
    LessonsService,
    LeadsService,
    AttendanceService,
    BillingService,
    DashboardService,
    GeminiService,
    AssistantToolsService,
    AssistantService,
    DocumentsService,
    RoomsService,
    TokensService,
    ParentsService,
    UsersService,
    TelegramService,
    AbsenceNotifier,
    SiteDb,
    SiteChatService,
    { provide: APP_FILTER, useClass: PgErrorFilter },
    // Порядок важен: сначала кто вы (AuthGuard), потом что вам можно (RolesGuard)
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
