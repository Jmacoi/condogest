#!/bin/sh
# ==============================================================================
# CondoGest SaaS — Aprovisionamiento automatizado de VPS Ubuntu 24.04 LTS
# Configura: actualizaciones de seguridad, UFW, Fail2Ban, Swap, Docker + Compose
# y rotación de logs.
# Uso: sudo sh scripts/setup_server.sh
# ==============================================================================
set -eu

if [ "$(id -u)" -ne 0 ]; then
  echo "ERROR: Ejecuta este script como root (sudo sh scripts/setup_server.sh)." >&2
  exit 1
fi

SWAP_SIZE="${SWAP_SIZE:-2G}"
APP_DIR="${APP_DIR:-/opt/condogest}"

echo "[1/6] Actualizando paquetes del sistema..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y
apt-get install -y ca-certificates curl gnupg lsb-release ufw fail2ban logrotate openssl

echo "[2/6] Configurando memoria Swap (${SWAP_SIZE}) si no existe..."
if ! swapon --show | grep -q "/swapfile"; then
  fallocate -l "${SWAP_SIZE}" /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  if ! grep -q "/swapfile" /etc/fstab; then
    echo "/swapfile none swap sw 0 0" >> /etc/fstab
  fi
fi

echo "[3/6] Configurando Firewall UFW (SSH 22, HTTP 80, HTTPS 443)..."
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "[4/6] Configurando Fail2Ban para protección SSH..."
cat <<'EOF' > /etc/fail2ban/jail.local
[sshd]
enabled = true
port = ssh
maxretry = 5
bantime = 3600
findtime = 600
EOF
systemctl enable fail2ban
systemctl restart fail2ban

echo "[5/6] Instalando Docker Engine y Docker Compose v2..."
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
    $(. /etc/os-release && echo "${VERSION_CODENAME}") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable docker
systemctl start docker

echo "[6/6] Configurando rotación de logs de Docker y directorio ${APP_DIR}..."
mkdir -p /etc/docker "${APP_DIR}"
cat <<'EOF' > /etc/docker/daemon.json
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "5"
  }
}
EOF
systemctl restart docker

echo "=== Servidor listo para desplegar CondoGest en ${APP_DIR} ==="
echo "Siguientes pasos:"
echo "  1. Clona el repo en ${APP_DIR}"
echo "  2. Configura .env.prod (ver DESPLIEGUE.md)"
echo "  3. Ejecuta: docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build"
