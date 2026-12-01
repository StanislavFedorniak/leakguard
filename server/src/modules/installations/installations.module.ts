import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InstallationAccessService } from './installation-access.service.js';
import { InstallationMember } from './installation-member.entity.js';
import { InstallationOwnerGuard } from './installation-owner.guard.js';
import { InstallationsController } from './installations.controller.js';
import { InstallationsService } from './installations.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([InstallationMember])],
  controllers: [InstallationsController],
  providers: [InstallationsService, InstallationAccessService, InstallationOwnerGuard],
  exports: [InstallationAccessService, InstallationOwnerGuard],
})
export class InstallationsModule {}
