output "db_password" {
  value     = aws_db_instance.main.password
  sensitive = true
}

output "api_token_secret_arn" {
  value = aws_secretsmanager_secret.api_token.arn
}
