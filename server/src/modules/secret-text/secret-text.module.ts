import { Module } from '@nestjs/common';
import { SecretTextPolicy } from './secret-text-policy.js';

@Module({ providers: [SecretTextPolicy], exports: [SecretTextPolicy] })
export class SecretTextModule {}
