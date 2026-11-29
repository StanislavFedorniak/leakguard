CREATE ROLE reporting LOGIN;
ALTER ROLE reporting WITH PASSWORD '<<secret:password:high>>';
INSERT INTO users (email, role) VALUES ('admin@example.com', 'admin');
