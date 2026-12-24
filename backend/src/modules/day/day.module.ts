import { Module } from '@nestjs/common';
import { DayController } from './day.controller';
import { DayModel } from './day.model';
import { DayService } from './day.service';

@Module({
  controllers: [DayController],
  providers: [DayModel, DayService],
})
export class DayModule {}
