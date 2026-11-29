trigger: [main]
variables:
  - group: shop-secrets
  - name: npmToken
    value: <<secret:alnum40:medium>>
steps:
  - task: AzureKeyVault@2
    inputs:
      keyVaultName: shop-kv
      secretsFilter: 'DbPassword,ApiToken'
  - script: npm publish
    env:
      NODE_AUTH_TOKEN: $(npmToken)
      SONAR_TOKEN: $(SonarToken)
