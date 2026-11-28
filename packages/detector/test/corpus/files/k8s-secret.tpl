apiVersion: v1
kind: Secret
metadata:
  name: app-credentials
  namespace: shop
type: Opaque
stringData:
  DB_PASSWORD: "<<secret:password:critical>>"
  API_TOKEN: "<<secret:alnum40:high>>"
