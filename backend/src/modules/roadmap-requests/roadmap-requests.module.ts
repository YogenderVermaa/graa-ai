import { Module } from '@nestjs/common';
import { RoadmapRequestsController } from './roadmap-requests.controller';

@Module({
  controllers: [RoadmapRequestsController],
})
export class RoadmapRequestsModule {}
