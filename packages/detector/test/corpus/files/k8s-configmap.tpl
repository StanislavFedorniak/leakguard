apiVersion: v1
kind: ConfigMap
metadata:
  name: api-config
data:
  DATABASE_HOST: db.internal
  LOG_FORMAT: json
  AUTH_TOKEN_TTL: "3600"
  TOKEN_AUDIENCE: shop-api
  PASSWORD_RESET_URL: https://shop.example.com/reset
