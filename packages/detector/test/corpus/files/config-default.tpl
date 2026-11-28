{
  "db": {
    "host": "db.internal",
    "port": 5432,
    "user": "app",
    "password": "<<secret:password:critical>>"
  },
  "github": {
    "appId": 123456,
    "webhookSecret": "<<secret:hex32:high>>"
  },
  "session": {
    "cookieName": "sid",
    "maxAge": 86400,
    "tokenType": "Bearer"
  },
  "cacheKeyPrefix": "leakguard:"
}
