service: shop-api
provider:
  name: aws
  runtime: nodejs20.x
  environment:
    STRIPE_KEY: ${ssm:/shop/stripe-key}
    DB_PASSWORD: ${ssm:/shop/db-password~true}
    SLACK_TOKEN: <<secret:slack-token:medium>>
functions:
  api:
    handler: dist/handler.main
