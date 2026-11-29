apiVersion: external-secrets.io/v1beta1
kind: ExternalSecret
spec:
  secretStoreRef:
    name: vault-backend
  target:
    name: shop-db
  data:
    - secretKey: password
      remoteRef:
        key: shop/production/database
        property: password
