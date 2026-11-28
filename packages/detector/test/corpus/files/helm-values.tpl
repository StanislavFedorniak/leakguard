image:
  repository: ghcr.io/example/shop
  tag: "<<value:sha1>>"
postgresql:
  auth:
    username: shop
    password: "<<secret:password:high>>"
    existingSecret: ""
ingress:
  enabled: true
  tls:
    - secretName: shop-tls
      hosts: [shop.example.com]
