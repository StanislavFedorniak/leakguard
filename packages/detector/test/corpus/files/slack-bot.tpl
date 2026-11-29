const { App } = require('@slack/bolt');

const app = new App({
  token: '<<secret:slack-token:medium>>',
  signingSecret: process.env.SLACK_SIGNING_SECRET,
});

(async () => {
  await app.start(3000);
})();
