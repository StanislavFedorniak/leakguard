def test_reads_secret(monkeypatch):
    monkeypatch.setenv("APP_SECRET", "not-a-real-secret")
    monkeypatch.setenv("STRIPE_KEY", "<<secret:stripe-test:low>>")
    settings = load_settings()
    assert settings.secret == "not-a-real-secret"
