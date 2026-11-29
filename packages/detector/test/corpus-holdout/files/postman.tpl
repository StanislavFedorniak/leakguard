{
  "info": { "name": "Shop", "_postman_id": "<<value:uuid>>" },
  "auth": {
    "type": "bearer",
    "bearer": [{ "key": "token", "value": "<<secret:jwt:medium>>", "type": "string" }]
  },
  "variable": [
    { "key": "apiKey", "value": "{{API_KEY}}" },
    { "key": "baseUrl", "value": "https://api.shop.io" }
  ]
}
