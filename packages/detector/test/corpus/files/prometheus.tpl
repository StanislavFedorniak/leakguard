scrape_configs:
  - job_name: kubernetes-pods
    bearer_token_file: /var/run/secrets/kubernetes.io/serviceaccount/token
  - job_name: shop-api
    basic_auth:
      username: prometheus
      password: <<secret:password-short:high>>
    static_configs:
      - targets: ["api:9100"]
