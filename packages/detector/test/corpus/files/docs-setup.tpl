# Local setup

1. Copy `.env.example` to `.env` and fill in the values.
2. Start the database: `docker compose up -d db`.
3. Use this token to try the API:

   ```
   Authorization: Bearer <<secret:jwt:low>>
   ```
