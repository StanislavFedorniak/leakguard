spring:
  datasource:
    url: jdbc:postgresql://db.internal:5432/shop
    username: shop
    password: <<secret:password:critical>>
jwt:
  secret: <<secret:base64:critical>>
  expiration: 86400
stripe:
  api-key: ${STRIPE_KEY}
