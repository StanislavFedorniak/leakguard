services:
  api:
    image: ghcr.io/shop/api@sha256:<<value:sha256>>
    environment:
      - STRIPE_SECRET_KEY=<<secret:stripe-live:critical>>
      - DB_PASSWORD=${DB_PASSWORD:?DB_PASSWORD is required}
      - AMQP_URL=amqp://shop:<<secret:password-short:critical>>@mq:5672/shop
    secrets:
      - source: api_token
        target: /run/secrets/api_token
