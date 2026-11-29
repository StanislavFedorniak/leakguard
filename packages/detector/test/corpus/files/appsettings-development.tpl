{
  "ConnectionStrings": {
    "DefaultConnection": "Server=localhost;Database=shop_dev;Trusted_Connection=True;",
    "Reporting": "Server=localhost;Database=reports;User Id=sa;Password=<your-password>;"
  },
  "Jwt": {
    "Issuer": "https://localhost:5001",
    "SigningKey": "${JWT_SIGNING_KEY}"
  },
  "Stripe": {
    "SecretKey": "<<value:stripe-test-placeholder>>"
  }
}
