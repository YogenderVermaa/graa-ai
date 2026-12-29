import { Global, Module } from '@nestjs/common';
import { AppLogger } from '../common/logger/app-logger.service';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [AppLogger, PrismaService],
  exports: [AppLogger, PrismaService],
})
export class DatabaseModule {}
