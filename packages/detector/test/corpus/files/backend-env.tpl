NODE_ENV=production
PORT=3000
APP_URL=https://shop.example.com
LOG_LEVEL=info
SESSION_TTL=3600
REQUEST_ID_HEADER=x-request-id
SENTRY_RELEASE=<<value:sha1>>

DATABASE_URL=postgres://shop_app:<<secret:password:critical>>@db.internal:5432/shop
GITHUB_TOKEN=<<secret:github-pat:critical>>
AWS_ACCESS_KEY_ID=<<secret:aws-access-key-id:critical>>
AWS_SECRET_ACCESS_KEY=<<secret:aws-secret-access-key:critical>>
AWS_REGION=eu-central-1
STRIPE_SECRET_KEY=<<secret:stripe-live:critical>>
SLACK_WEBHOOK_URL=<<secret:slack-webhook:high>>
JWT_SECRET=<<secret:alnum40:critical>>
