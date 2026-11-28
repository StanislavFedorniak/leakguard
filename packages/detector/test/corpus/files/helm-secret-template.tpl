apiVersion: v1
kind: Secret
metadata:
  name: {{ include "shop.fullname" . }}
stringData:
  DB_PASSWORD: {{ .Values.postgresql.auth.password | quote }}
  API_TOKEN: {{ required "apiToken is required" .Values.apiToken | quote }}
