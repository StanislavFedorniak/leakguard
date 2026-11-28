package main

import (
	"database/sql"
	"net/http"
	"os"
)

const githubToken = "<<secret:github-oauth:high>>"

func main() {
	dsn := "postgres://svc:<<secret:password:high>>@pg:5432/svc?sslmode=disable"
	db, _ := sql.Open("postgres", dsn)
	defer db.Close()
	secret := os.Getenv("JWT_SECRET")
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		token := r.Header.Get("Authorization")
		_ = token
		_ = secret
	})
	http.ListenAndServe(":8080", nil)
}
