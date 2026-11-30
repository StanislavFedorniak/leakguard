import { Module } from '@nestjs/common';
import { CONTENT_SOURCE } from './content-source.js';
import { GitHubApiContentSource } from './github-api-content-source.js';
import { GitHubAppAuth } from './github-app-auth.js';
import { GITHUB_APP_CLIENT } from './github-app-client.js';
import { HttpGitHubAppClient } from './http-github-app-client.js';

/** GitHub on behalf of the app. Needs the private key, so only the worker imports it. */
@Module({
  providers: [
    GitHubAppAuth,
    { provide: GITHUB_APP_CLIENT, useClass: HttpGitHubAppClient },
    { provide: CONTENT_SOURCE, useClass: GitHubApiContentSource },
  ],
  exports: [GITHUB_APP_CLIENT, CONTENT_SOURCE],
})
export class GitHubAppModule {}
