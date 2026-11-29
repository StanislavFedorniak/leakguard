CREATE USER 'report'@'%' IDENTIFIED BY '<<secret:password:high>>';
GRANT SELECT ON shop.* TO 'report'@'%';
ALTER TABLE accounts ADD COLUMN password_reset_token VARCHAR(64);
