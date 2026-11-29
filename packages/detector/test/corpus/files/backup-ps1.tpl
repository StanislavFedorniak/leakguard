$env:PGPASSWORD = "<<secret:password:high>>"
pg_dump -h db.internal -U app shop | Out-File -Encoding utf8 backup.sql
Remove-Item Env:\PGPASSWORD
