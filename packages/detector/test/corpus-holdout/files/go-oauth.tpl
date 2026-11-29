package oauth

var conf = &oauth2.Config{
	ClientID:     "812345678901-shop.apps.googleusercontent.com",
	ClientSecret: "<<secret:alnum32:high>>",
	RedirectURL:  "https://shop.io/oauth/callback",
	Endpoint:     google.Endpoint,
}

func accessToken(ctx context.Context) (string, error) {
	token, err := conf.TokenSource(ctx, nil).Token()
	return token.AccessToken, err
}
