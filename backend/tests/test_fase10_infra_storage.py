from pathlib import Path

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import InMemoryStorage

REPO_ROOT = Path(settings.BASE_DIR).parent


def test_storage_config_defaults_and_s3_settings():
    assert settings.STORAGE_BACKEND in ("local", "s3")
    assert settings.AWS_S3_SIGNATURE_VERSION == "s3v4"
    assert settings.AWS_S3_FILE_OVERWRITE is False
    assert settings.AWS_DEFAULT_ACL is None
    assert "default" in settings.STORAGES
    assert "staticfiles" in settings.STORAGES


def test_storage_upload_and_read_roundtrip():
    storage = InMemoryStorage()
    saved_name = storage.save("comprobantes/test_pago.txt", ContentFile(b"comprobante-ok"))
    assert storage.exists(saved_name)
    with storage.open(saved_name, "rb") as fh:
        assert fh.read() == b"comprobante-ok"
    storage.delete(saved_name)
    assert not storage.exists(saved_name)


def test_vps_infra_scripts_and_nginx_config_exist_and_valid():
    setup_sh = REPO_ROOT / "scripts" / "setup_server.sh"
    backup_sh = REPO_ROOT / "scripts" / "backup_db.sh"
    nginx_conf = REPO_ROOT / "deploy" / "nginx" / "condogest.conf"
    compose_prod = REPO_ROOT / "docker-compose.prod.yml"
    despliegue_md = REPO_ROOT / "DESPLIEGUE.md"

    for path in (setup_sh, backup_sh, nginx_conf, compose_prod, despliegue_md):
        assert path.exists(), f"Falta archivo de infraestructura: {path}"

    setup_txt = setup_sh.read_text(encoding="utf-8")
    assert "set -eu" in setup_txt
    assert "ufw" in setup_txt
    assert "fail2ban" in setup_txt
    assert "docker-compose-plugin" in setup_txt
    assert "/swapfile" in setup_txt

    backup_txt = backup_sh.read_text(encoding="utf-8")
    assert "set -eu" in backup_txt
    assert "pg_dump" in backup_txt
    assert "aes-256-cbc" in backup_txt
    assert "BACKUP_S3_BUCKET" in backup_txt

    nginx_txt = nginx_conf.read_text(encoding="utf-8")
    assert "ssl_protocols TLSv1.2 TLSv1.3;" in nginx_txt
    assert "Strict-Transport-Security" in nginx_txt
    assert "limit_req_zone" in nginx_txt
    assert "client_max_body_size" in nginx_txt
    assert nginx_txt.count("{") == nginx_txt.count("}")
