import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RepositoriesController } from './repositories.controller.js';
import { RepositoriesService } from './repositories.service.js';
import { RepositoryAccessService } from './repository-access.service.js';
import { RepositoryEntity } from './repository.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([RepositoryEntity])],
  controllers: [RepositoriesController],
  providers: [RepositoriesService, RepositoryAccessService],
  exports: [RepositoryAccessService],
})
export class RepositoriesModule {}
