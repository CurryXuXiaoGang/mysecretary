# 构建上下文是仓库根目录（入口脚本在 deploy/docker/ 下）：
#   docker build --platform linux/arm64 -f backend/Dockerfile -t mysecretary-backend .
# 根目录的 .dockerignore 是白名单，只放行构建需要的文件，保证镜像里没有 config.yaml 等密钥。
# 基础镜像用 ECR Public 上的 Docker 官方镜像（与 Docker Hub 内容一致），不依赖 Docker Hub 的可达性。
# deploy/release.sh 在 ECR Public 拉不到时用 --build-arg NODE_IMAGE= 换成 Docker Hub 上的同一个镜像。
ARG NODE_IMAGE=public.ecr.aws/docker/library/node:24-bookworm-slim

# ---- 构建阶段：装全部依赖、编译，再剔除开发依赖 ----
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
# 项目已知的 peer 依赖冲突（ioredis / typeorm），本地也是这样装的
RUN npm ci --legacy-peer-deps
COPY backend/tsconfig.json backend/tsconfig.build.json backend/nest-cli.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev --legacy-peer-deps

# ---- 网页 ----
FROM ${NODE_IMAGE} AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# ---- 运行阶段 ----
FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    TZ=Asia/Shanghai
WORKDIR /app

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./package.json
# 网页静态文件，由后端同域提供（见 backend/src/web-static.ts）
COPY --from=web --chown=node:node /web/dist ./web-dist
COPY --chown=node:node deploy/docker/entrypoint.js deploy/docker/db-init.js ./deploy/
COPY --chown=node:node deploy/docker/admin ./deploy/admin

# RDS 的根证书包，连接数据库时用来验证服务器证书（见 entrypoint.js 的 DB_SSLROOTCERT）
ADD --chown=node:node https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /app/certs/rds-global-bundle.pem

# 入口脚本要在 /app 下写 config.yaml
RUN chown node:node /app
USER node

EXPOSE 3000
# 入口脚本先用 Secrets Manager 注入的值渲染出 config.yaml，再启动 CMD；
# 一次性任务通过命令覆盖换掉 CMD，同样会先经过它。
ENTRYPOINT ["node", "/app/deploy/entrypoint.js"]
CMD ["node", "dist/main"]
