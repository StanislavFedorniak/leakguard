services:
  db:
    image: postgres@sha256:<<value:sha256>>
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: <<secret:password:critical>>
      POSTGRES_DB: app
  api:
    build: .
    environment:
      DATABASE_URL: postgres://app:${POSTGRES_PASSWORD}@db:5432/app
      REDIS_PASSWORD: "${REDIS_PASSWORD:-}"
      JWT_SECRET: ${JWT_SECRET:?set JWT_SECRET}
    depends_on: [db]
  pgadmin:
    image: dpage/pgadmin4
    environment:
      PGADMIN_DEFAULT_EMAIL: admin@example.com
      PGADMIN_DEFAULT_PASSWORD: admin
