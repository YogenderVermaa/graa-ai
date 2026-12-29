import { Module } from '@nestjs/common';
import { ProfileController } from './profile.controller';
import { ProfileModel } from './profile.model';
import { ProfileService } from './profile.service';

@Module({
  controllers: [ProfileController],
  providers: [ProfileModel, ProfileService],
})
export class ProfileModule {}
