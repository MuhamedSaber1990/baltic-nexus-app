#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 VM for Baltic Nexus (tested on Azure; also handles Oracle Cloud images).
# Usage on the VM:  curl -fsSL <raw-url-of-this-file> | bash -s -- <git-repo-url>
#               or: bash deploy/setup-vm.sh <git-repo-url>
# Safe to run again: every step checks whether it is already done.
set -euo pipefail
REPO_URL="${1:-}"
APP_DIR=/opt/baltic-nexus

echo "==> Installing Docker"
if ! command -v docker >/dev/null; then
  sudo apt-get update -y
  sudo apt-get install -y docker.io docker-compose-v2 git
  sudo systemctl enable --now docker
  sudo usermod -aG docker "$USER"
fi

# Oracle's Ubuntu images reject inbound traffic except SSH in iptables; other clouds (Azure) filter only
# in their network security group, where ports 80 and 443 must be allowed.
if sudo iptables -S INPUT | grep -q -- '-j REJECT'; then
  echo "==> Opening ports 80 and 443 in the VM firewall"
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y netfilter-persistent iptables-persistent
  for port in 80 443; do
    if ! sudo iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null; then
      sudo iptables -I INPUT 6 -p tcp --dport "$port" -m state --state NEW -j ACCEPT
    fi
  done
  sudo netfilter-persistent save
fi

echo "==> Adding 2 GB of swap for image builds"
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "==> Getting the code"
if [ ! -d "$APP_DIR/.git" ]; then
  [ -n "$REPO_URL" ] || { echo "Pass the repository URL: bash setup-vm.sh <git-repo-url>"; exit 1; }
  sudo mkdir -p "$APP_DIR" && sudo chown "$USER" "$APP_DIR"
  git clone "$REPO_URL" "$APP_DIR"
fi
cd "$APP_DIR"

if [ ! -f deploy/.env.production ]; then
  cp deploy/.env.production.example deploy/.env.production
  chmod 600 deploy/.env.production
  echo
  echo "Created deploy/.env.production. Fill in every <...> value, then run:"
  echo "  cd $APP_DIR && bash deploy/update.sh"
  exit 0
fi

bash deploy/update.sh
