library(DBI)
con <- dbConnect(
  RPostgres::Postgres(),
  host = "pg.internal",
  user = "analyst",
  password = "<<secret:password-short:high>>"
)
token_counts <- dbGetQuery(con, "select token_type, count(*) from tokens group by 1")
