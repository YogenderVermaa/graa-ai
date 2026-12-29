import { Module } from '@nestjs/common';
import { GoalsController } from './goals.controller';
import { GoalsModel } from './goals.model';
import { GoalsService } from './goals.service';

@Module({
  controllers: [GoalsController],
  providers: [GoalsModel, GoalsService],
  exports: [GoalsModel, GoalsService],
})
export class GoalsModule {}
