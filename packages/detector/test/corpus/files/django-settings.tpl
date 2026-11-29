import os

DEBUG = False
ALLOWED_HOSTS = ["shop.example.com"]
SECRET_KEY = "<<secret:alnum40:high>>"
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD")
SESSION_COOKIE_SECURE = True
