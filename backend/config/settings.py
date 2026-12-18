import os
import warnings
from datetime import timedelta
from pathlib import Path
from urllib.parse import unquote, urlparse

from celery.schedules import crontab
from corsheaders.defaults import default_headers
from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR.parent / ".env")
load_dotenv(BASE_DIR / ".env")

SECRET_KEY = os.getenv("SECRET_KEY", "dev-insecure-key")
DEBUG = os.getenv("DEBUG", "False").lower() == "true"
if not DEBUG and SECRET_KEY == "dev-insecure-key":
    raise ImproperlyConfigured("SECRET_KEY insegura en producción (DEBUG=False). Configura SECRET_KEY.")
ALLOWED_HOSTS = [h.strip() for h in os.getenv("ALLOWED_HOSTS", "localhost").split(",") if h.strip()]
KOYEB_PUBLIC_DOMAIN = os.getenv("KOYEB_PUBLIC_DOMAIN", "").strip()
RAILWAY_PUBLIC_DOMAIN = os.getenv("RAILWAY_PUBLIC_DOMAIN", "").strip()
for _platform_domain in (KOYEB_PUBLIC_DOMAIN, RAILWAY_PUBLIC_DOMAIN):
    if _platform_domain and _platform_domain not in ALLOWED_HOSTS:
        ALLOWED_HOSTS.append(_platform_domain)

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "drf_spectacular",
    "apps.core",
    "apps.usuarios",
    "apps.condominios",
    "apps.finanzas",
    "apps.pagos",
    "apps.reportes",
    "apps.suscripciones",
    "apps.comunidad",
    "apps.nomina",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "DIRS": [],
    "APP_DIRS": True,
    "OPTIONS": {"context_processors": [
        "django.template.context_processors.request",
        "django.contrib.auth.context_processors.auth",
        "django.contrib.messages.context_processors.messages",
    ]},
}]

# PostgreSQL es la base oficial. SQLite solo si DB_ENGINE=sqlite (pruebas locales sin Docker).
DATABASE_URL = os.getenv("DATABASE_URL", "").strip().strip('"').strip("'")
if os.getenv("DB_ENGINE") == "sqlite":
    DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": BASE_DIR / "db.sqlite3"}}
elif DATABASE_URL:
    _parsed = urlparse(DATABASE_URL)
    DATABASES = {"default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": unquote(_parsed.path.lstrip("/") or "postgres"),
        "USER": unquote(_parsed.username or "postgres"),
        "PASSWORD": unquote(_parsed.password or ""),
        "HOST": _parsed.hostname or "localhost",
        "PORT": str(_parsed.port or 5432),
        "CONN_MAX_AGE": int(os.getenv("DB_CONN_MAX_AGE", "60")),
        "OPTIONS": {"sslmode": os.getenv("POSTGRES_SSLMODE", "require")},
    }}
else:
    _pg_opts = {}
    if os.getenv("POSTGRES_SSLMODE"):
        _pg_opts["sslmode"] = os.getenv("POSTGRES_SSLMODE")
    DATABASES = {"default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.getenv("POSTGRES_DB", "condominios"),
        "USER": os.getenv("POSTGRES_USER", "condominios"),
        "PASSWORD": os.getenv("POSTGRES_PASSWORD", "condominios"),
        "HOST": os.getenv("POSTGRES_HOST", "localhost"),
        "PORT": os.getenv("POSTGRES_PORT", "5432"),
        "OPTIONS": _pg_opts,
    }}

_raw_redis_url = os.getenv("REDIS_URL")
REDIS_URL = (
    _raw_redis_url.strip()
    if _raw_redis_url is not None
    else ("redis://localhost:6379/0" if DEBUG else "")
)

if os.getenv("CACHE_BACKEND") == "locmem" or os.getenv("DB_ENGINE") == "sqlite" or not REDIS_URL:
    CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
else:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": REDIS_URL,
        }
    }

AUTH_USER_MODEL = "usuarios.Usuario"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
LANGUAGE_CODE = "es-ve"
TIME_ZONE = "America/Caracas"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

# Almacenamiento persistente: local (default) o S3 / Cloudflare R2 (STORAGE_BACKEND=s3)
STORAGE_BACKEND = os.getenv("STORAGE_BACKEND", "local").strip().lower()
AWS_ACCESS_KEY_ID = os.getenv("AWS_ACCESS_KEY_ID", "")
AWS_SECRET_ACCESS_KEY = os.getenv("AWS_SECRET_ACCESS_KEY", "")
AWS_STORAGE_BUCKET_NAME = os.getenv("AWS_STORAGE_BUCKET_NAME", "")
AWS_S3_REGION_NAME = os.getenv("AWS_S3_REGION_NAME", "auto")
AWS_S3_ENDPOINT_URL = os.getenv("AWS_S3_ENDPOINT_URL", "") or None
AWS_S3_CUSTOM_DOMAIN = os.getenv("AWS_S3_CUSTOM_DOMAIN", "") or None
AWS_S3_SIGNATURE_VERSION = "s3v4"
AWS_S3_FILE_OVERWRITE = False
AWS_DEFAULT_ACL = None
AWS_QUERYSTRING_AUTH = os.getenv("AWS_QUERYSTRING_AUTH", "True").lower() == "true"

_s3_options: dict = {}
if STORAGE_BACKEND == "s3":
    try:
        from botocore.config import Config as BotoConfig

        _s3_options["client_config"] = BotoConfig(
            signature_version="s3v4",
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
        )
    except Exception:
        pass

_default_storage = (
    {"BACKEND": "storages.backends.s3.S3Storage", "OPTIONS": _s3_options}
    if STORAGE_BACKEND == "s3"
    else {"BACKEND": "django.core.files.storage.FileSystemStorage"}
)
_static_storage = (
    {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"}
    if DEBUG
    else {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"}
)
STORAGES = {
    "default": _default_storage,
    "staticfiles": _static_storage,
}

CORS_ALLOWED_ORIGINS = [o.strip() for o in os.getenv("CORS_ALLOWED_ORIGINS", "").split(",") if o.strip()]
CORS_ALLOW_HEADERS = [*default_headers, "x-condominio-id", "idempotency-key"]
CSRF_TRUSTED_ORIGINS = [o.strip() for o in os.getenv("CSRF_TRUSTED_ORIGINS", "").split(",") if o.strip()]
for _platform_domain in (KOYEB_PUBLIC_DOMAIN, RAILWAY_PUBLIC_DOMAIN):
    if _platform_domain:
        _platform_origin = f"https://{_platform_domain}"
        if _platform_origin not in CSRF_TRUSTED_ORIGINS:
            CSRF_TRUSTED_ORIGINS.append(_platform_origin)

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework_simplejwt.authentication.JWTAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_THROTTLE_RATES": {
        "login": os.getenv("LOGIN_RATE_LIMIT", "5/min"),
        "refresh": os.getenv("REFRESH_RATE_LIMIT", "20/min"),
        "register": os.getenv("REGISTER_RATE_LIMIT", "5/min"),
        "unirse_get": os.getenv("UNIRSE_GET_RATE_LIMIT", "30/min"),
    },
}
if not DEBUG:
    REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"] = ["rest_framework.renderers.JSONRenderer"]

SPECTACULAR_SETTINGS = {"TITLE": "API Condominios", "VERSION": "1.0.0"}
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=30),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
}

# Validadores de contraseñas y cifrado (Argon2 primario + MultiFernet para campos PII)
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher",
    "django.contrib.auth.hashers.BCryptSHA256PasswordHasher",
]
FIELD_ENCRYPTION_KEYS = os.getenv("FIELD_ENCRYPTION_KEYS", "")
if not DEBUG and not FIELD_ENCRYPTION_KEYS.strip():
    warnings.warn(
        "FIELD_ENCRYPTION_KEYS no está definido en producción; usando SECRET_KEY como respaldo.",
        RuntimeWarning,
    )

CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = CELERY_BROKER_URL
CELERY_TIMEZONE = TIME_ZONE

BCV_API_URL = os.getenv("BCV_API_URL", "https://ve.dolarapi.com/v1/cotizaciones")
BCV_SCRAPING_URL = os.getenv("BCV_SCRAPING_URL", "https://www.bcv.org.ve/")
BCV_SYNC_COOLDOWN_SECONDS = int(os.getenv("BCV_SYNC_COOLDOWN_SECONDS", "300"))

CELERY_BEAT_SCHEDULE = {
    "actualizar-tasas-bcv": {
        "task": "apps.finanzas.tasks.actualizar_tasas_bcv",
        "schedule": crontab(minute=0, hour="8-18"),
    },
    "notificar-morosos-diario": {
        "task": "apps.core.tasks.notificar_morosos_diario_task",
        "schedule": crontab(hour=9, minute=0),
    },
    "aplicar-mora-mensual-diario": {
        "task": "apps.finanzas.tasks.aplicar_mora_mensual_task",
        "schedule": crontab(hour=8, minute=30),
    },
}

PAGO_COOLDOWN_SECONDS = int(os.getenv("PAGO_COOLDOWN_SECONDS", "60"))

# Notificaciones por correo (Brevo / Resend / SendGrid / Gmail Webhook / SMTP / Console)
EMAIL_PROVIDER = os.getenv("EMAIL_PROVIDER", "console")
EMAIL_BACKEND = os.getenv("EMAIL_BACKEND", "django.core.mail.backends.console.EmailBackend")
DEFAULT_FROM_EMAIL = os.getenv("DEFAULT_FROM_EMAIL", "CondoGest <no-reply@condogest.ve>")
BREVO_API_KEY = os.getenv("BREVO_API_KEY", "")
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "")
SENDGRID_API_KEY = os.getenv("SENDGRID_API_KEY", "")
GMAIL_WEBHOOK_URL = os.getenv("GMAIL_WEBHOOK_URL", "")
GMAIL_WEBHOOK_TOKEN = os.getenv("GMAIL_WEBHOOK_TOKEN", "")
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000")

EMAIL_HOST = os.getenv("EMAIL_HOST", "")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = os.getenv("EMAIL_USE_TLS", "True").lower() == "true"

# Seguridad y HTTPS/SSL en producción
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = os.getenv("SECURE_SSL_REDIRECT", "True").lower() == "true"
    SECURE_REDIRECT_EXEMPT = [r"^api/health/?$"]
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = int(os.getenv("SECURE_HSTS_SECONDS", "31536000"))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD = True
