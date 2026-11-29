import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InstallationMember } from './installation-member.entity.js';
import { InstallationsController } from './installations.controller.js';
import { InstallationsService } from './installations.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([InstallationMember])],
  controllers: [InstallationsController],
  providers: [InstallationsService],
})
export class InstallationsModule {}
