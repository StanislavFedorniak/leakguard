package com.shop;

public final class MailConfig {
    private static final String SMTP_USER = "mailer@example.com";
    private static final String SMTP_PASSWORD = "<<secret:password-short:high>>";
    private final String apiKey = System.getenv("MAIL_API_KEY");

    public String password() {
        return SMTP_PASSWORD;
    }
}
