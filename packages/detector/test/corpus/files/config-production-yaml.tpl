smtp:
  host: smtp.example.com
  user: mailer
  password: <<secret:password-short:critical>>
stripe:
  secret_key: <<secret:stripe-test:medium>>
google:
  maps_api_key: <<secret:google-api-key:high>>
auth:
  token_ttl: 15m
  refresh_token_ttl: 720h
  password_min_length: 12
  token_issuer: https://auth.example.com
