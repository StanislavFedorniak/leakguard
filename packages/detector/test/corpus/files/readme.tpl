# Shop API

## Configuration

```sh
export GITHUB_TOKEN=<<value:github-pat-placeholder>>
export AWS_ACCESS_KEY_ID=<<value:aws-example-key>>
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/shop
```

To call the API from the terminal:

```sh
curl -H "Authorization: token <<secret:github-pat:low>>" https://api.github.com/user
```
