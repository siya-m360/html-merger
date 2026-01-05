#!/usr/bin/env bash
set -euo pipefail

ARTIFACT_DIR="${1:-$HOME/html-merger_build}"
NGINX_CONF_SRC="${2:-$HOME/html-merger-deploy/html-merger.conf}"
DEPLOY_ROOT="${3:-/var/www/html-merger}"
CURRENT_DIR="${DEPLOY_ROOT}/current"
RELEASES_DIR="${DEPLOY_ROOT}/releases"
TIMESTAMP="$(date +'%Y%m%d-%H%M%S')"
RELEASE_DIR="${RELEASES_DIR}/${TIMESTAMP}"

echo "[1/7] Ensuring required packages are installed (nginx, rsync)..."
if ! command -v nginx >/dev/null 2>&1; then
  sudo apt-get update -y
  sudo apt-get install -y nginx
  sudo systemctl enable nginx
fi
if ! command -v rsync >/dev/null 2>&1; then
  sudo apt-get update -y
  sudo apt-get install -y rsync
fi

echo "[2/7] Preparing directory structure under ${DEPLOY_ROOT} ..."
sudo mkdir -p "${RELEASES_DIR}"
sudo mkdir -p "${CURRENT_DIR}"
sudo chown -R www-data:www-data "${DEPLOY_ROOT}"

echo "[3/7] Creating new release at ${RELEASE_DIR} ..."
sudo mkdir -p "${RELEASE_DIR}"
sudo rsync -a --delete "${ARTIFACT_DIR}/" "${RELEASE_DIR}/"
sudo chown -R www-data:www-data "${RELEASE_DIR}"

echo "[4/7] Updating 'current' symlink to new release ..."
if [ -e "${CURRENT_DIR}" ] || [ -L "${CURRENT_DIR}" ]; then
  sudo rm -rf "${CURRENT_DIR}"
fi
sudo ln -s "${RELEASE_DIR}" "${CURRENT_DIR}"

echo "[5/7] Installing Nginx site configuration ..."
SITE_AVAILABLE="/etc/nginx/sites-available/html-merger"
SITE_ENABLED="/etc/nginx/sites-enabled/html-merger"
if [ -f "${NGINX_CONF_SRC}" ]; then
  sudo cp "${NGINX_CONF_SRC}" "${SITE_AVAILABLE}"
  if [ ! -L "${SITE_ENABLED}" ]; then
    sudo ln -s "${SITE_AVAILABLE}" "${SITE_ENABLED}"
  fi
  # Disable default site if present to avoid conflicts
  if [ -L "/etc/nginx/sites-enabled/default" ]; then
    sudo rm -f /etc/nginx/sites-enabled/default
  fi
else
  echo "ERROR: Nginx config not found at ${NGINX_CONF_SRC}" >&2
  exit 1
fi

echo "[6/7] Testing and reloading Nginx ..."
sudo nginx -t
sudo systemctl reload nginx || sudo systemctl restart nginx

echo "[7/7] (Optional) Opening firewall for HTTP if UFW exists ..."
if command -v ufw >/dev/null 2>&1; then
  sudo ufw allow 'Nginx Full' || true
fi

echo "Deployment complete. App served from ${CURRENT_DIR} via Nginx."


