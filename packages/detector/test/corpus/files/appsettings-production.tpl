{
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "Microsoft.AspNetCore": "Warning"
    }
  },
  "AllowedHosts": "*",
  "ConnectionStrings": {
    "DefaultConnection": "Server=sql.internal;Database=shop;User Id=shop_app;Password=<<secret:password:critical>>;TrustServerCertificate=True"
  },
  "AzureAd": {
    "Instance": "https://login.microsoftonline.com/",
    "TenantId": "<<value:uuid>>",
    "ClientId": "<<value:uuid>>",
    "ClientSecret": "<<secret:alnum40:critical>>"
  },
  "Jwt": {
    "Issuer": "https://api.example.com",
    "Audience": "shop",
    "SigningKey": "<<secret:base64:critical>>"
  },
  "Stripe": {
    "SecretKey": "<<secret:stripe-live:critical>>",
    "PublishableKey": "pk_live_<<value:alnum32>>"
  }
}
