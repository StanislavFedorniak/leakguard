from flask import Flask

app = Flask(__name__)
app.config["SECRET_KEY"] = "<<secret:hex32:high>>"
app.config["SQLALCHEMY_DATABASE_URI"] = "mysql://shop:<<secret:password-short:high>>@db.internal/shop"
app.config["JWT_TOKEN_LOCATION"] = ["headers", "cookies"]
app.config["WTF_CSRF_SECRET_KEY"] = os.environ["CSRF_SECRET"]
