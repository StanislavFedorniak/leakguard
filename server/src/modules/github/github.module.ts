import { Module } from '@nestjs/common';
import { GITHUB_OAUTH_CLIENT } from './github-oauth-client.js';
import { HttpGitHubOAuthClient } from './http-github-oauth-client.js';

@Module({
  providers: [{ provide: GITHUB_OAUTH_CLIENT, useClass: HttpGitHubOAuthClient }],
  exports: [GITHUB_OAUTH_CLIENT],
})
export class GitHubModule {}
