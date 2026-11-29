resource "aws_db_instance" "main" {
  engine            = "postgres"
  instance_class    = var.instance_type
  username          = var.db_username
  password          = var.db_password
  kms_key_id        = "arn:aws:kms:eu-central-1:123456789012:key/<<value:uuid>>"
  storage_encrypted = true
}

resource "aws_secretsmanager_secret" "db" {
  name = "prod/db/password"
}
