import { App } from 'octokit';

export const githubApp = new App({
  appId: Number(process.env.GITHUB_APP_ID),
  privateKey: process.env.GITHUB_APP_PRIVATE_KEY!.replace(/\\n/g, '\n'),
  webhooks: { secret: '<<secret:hex32:medium>>' },
});
