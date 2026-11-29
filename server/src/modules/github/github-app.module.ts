import { Module } from '@nestjs/common';
import { GITHUB_APP_CLIENT } from './github-app-client.js';
import { HttpGitHubAppClient } from './http-github-app-client.js';

/** GitHub on behalf of the app. Needs the private key, so only the worker imports it. */
@Module({
  providers: [{ provide: GITHUB_APP_CLIENT, useClass: HttpGitHubAppClient }],
  exports: [GITHUB_APP_CLIENT],
})
export class GitHubAppModule {}
