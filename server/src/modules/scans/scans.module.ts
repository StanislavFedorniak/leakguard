import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RepositoriesModule } from '../repositories/repositories.module.js';
import { Scan } from './scan.entity.js';
import { ScanSchedulingModule } from './scan-scheduling.module.js';
import { ScansController } from './scans.controller.js';
import { ScansService } from './scans.service.js';

/** API side: shows scans and starts them. */
@Module({
  imports: [TypeOrmModule.forFeature([Scan]), RepositoriesModule, ScanSchedulingModule],
  controllers: [ScansController],
  providers: [ScansService],
})
export class ScansModule {}
