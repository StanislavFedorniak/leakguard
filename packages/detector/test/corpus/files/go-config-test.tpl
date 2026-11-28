package config

import "testing"

func TestLoad(t *testing.T) {
	awsKey := "<<secret:aws-access-key-id:low>>"
	password := "secret-for-tests"
	cfg := Load(map[string]string{"AWS_ACCESS_KEY_ID": awsKey, "DB_PASSWORD": password})
	if cfg.AWSKey != awsKey {
		t.Fatal("unexpected key")
	}
}
