import Config

config :shop, ShopWeb.Endpoint,
  secret_key_base: "<<secret:base64:critical>>",
  live_view: [signing_salt: System.fetch_env!("LIVE_VIEW_SALT")]

config :shop, Shop.Repo,
  username: "shop",
  password: System.get_env("DB_PASSWORD"),
  hostname: "pg.internal"
