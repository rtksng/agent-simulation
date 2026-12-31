import { Module } from '@nestjs/common';
import { APP_CONFIG, loadConfig } from './config';
import { storageProvider } from './storage/storage.provider';
import { AdminGuard } from './common/auth';
import { FilesService } from './services/files.service';
import { GatewayService } from './services/gateway.service';
import { AuditService } from './services/audit.service';
import { CharactersService } from './services/characters.service';
import { ParticipantsService } from './services/participants.service';
import { RunsService } from './services/runs.service';
import { AuthController } from './controllers/auth.controller';
import { ParticipantsController } from './controllers/participants.controller';
import { PublicController } from './controllers/public.controller';
import { RunsController } from './controllers/runs.controller';
import { SimGateway } from './realtime/sim.gateway';

@Module({
  controllers: [AuthController, PublicController, ParticipantsController, RunsController],
  providers: [
    { provide: APP_CONFIG, useFactory: () => loadConfig() },
    storageProvider,
    AdminGuard,
    FilesService,
    GatewayService,
    AuditService,
    CharactersService,
    ParticipantsService,
    RunsService,
    SimGateway,
  ],
})
export class AppModule {}
