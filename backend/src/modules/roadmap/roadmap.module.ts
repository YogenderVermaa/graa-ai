import { Module } from '@nestjs/common';
import { RoadmapController } from './roadmap.controller';
import { RoadmapModel } from './roadmap.model';
import { RoadmapService } from './roadmap.service';

@Module({
  controllers: [RoadmapController],
  providers: [RoadmapModel, RoadmapService],
})
export class RoadmapModule {}
