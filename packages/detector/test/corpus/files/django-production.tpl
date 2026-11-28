import os

from .base import *  # noqa

AWS_ACCESS_KEY_ID = "<<secret:aws-access-key-id:high>>"
AWS_SECRET_ACCESS_KEY = "<<secret:aws-secret-access-key:high>>"
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "PASSWORD": os.environ["DB_PASSWORD"],
    }
}
