#!/usr/bin/env bash
# 启动 GitHub runner 自带的 PostgreSQL（默认停着）给后端测试用，不从镜像仓库拉任何东西。
# 只用在流水线里：会用 sudo 改 postgres 账号的密码。
set -euo pipefail

want=16 # 和线上 RDS 的大版本一样

sudo systemctl start postgresql.service
sudo -u postgres psql -v ON_ERROR_STOP=1 -qc "ALTER USER postgres PASSWORD 'postgres'"

version="$(sudo -u postgres psql -tAc 'show server_version')"
if [ "${version%%.*}" != "$want" ]; then
  echo "测试要用 PostgreSQL ${want}（和线上一样），这台 runner 自带的是 ${version}。" >&2
  exit 1
fi
echo "测试数据库：PostgreSQL ${version}"
