[database]
host = "pg.internal"
user = "svc"
password = "<<secret:password:critical>>"

[session]
cookie_key = "<<secret:base64:critical>>"
token_lifetime = "7days"

[search]
api_key = "<<secret:hex32:high>>"
