apiVersion: bitnami.com/v1alpha1
kind: SealedSecret
metadata:
  name: shop-db
spec:
  encryptedData:
    password: Ag<<value:base64>>
    api-token: Ag<<value:base64>>
