{
  "name": "shop",
  "dockerComposeFile": "docker-compose.yml",
  "remoteEnv": {
    "POSTGRES_PASSWORD": "postgres",
    "DATABASE_URL": "postgres://postgres:postgres@db:5432/shop"
  }
}
