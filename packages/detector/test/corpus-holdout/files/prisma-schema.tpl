datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Session {
  id           String @id @default(cuid())
  refreshToken String @unique
  passwordHash String
  tokenType    String
}
