import { Module } from '@nestjs/common';
import { GITHUB_OAUTH_CLIENT } from './github-oauth-client.js';
import { GITHUB_USER_CLIENT } from './github-user-client.js';
import { HttpGitHubOAuthClient } from './http-github-oauth-client.js';
import { HttpGitHubUserClient } from './http-github-user-client.js';

/** GitHub on behalf of users. Used by the API. */
@Module({
  providers: [
    { provide: GITHUB_OAUTH_CLIENT, useClass: HttpGitHubOAuthClient },
    { provide: GITHUB_USER_CLIENT, useClass: HttpGitHubUserClient },
  ],
  exports: [GITHUB_OAUTH_CLIENT, GITHUB_USER_CLIENT],
})
export class GitHubModule {}
