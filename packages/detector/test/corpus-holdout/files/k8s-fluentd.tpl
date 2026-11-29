apiVersion: v1
kind: Secret
metadata:
  name: fluentd
type: Opaque
stringData:
  DATADOG_API_KEY: <<secret:hex32:high>>
  aws_access_key_id: <<secret:aws-access-key-id:critical>>
  aws_secret_access_key: <<secret:aws-secret-access-key:critical>>
