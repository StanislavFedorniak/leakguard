# API

All requests need a key:

```
curl -H "X-Api-Key: <<secret:hex32:low>>" https://api.example.com/v1/orders
```

Authenticated endpoints also accept `Authorization: Bearer <token>`.
