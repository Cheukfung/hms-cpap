# HMS-CPAP 简体中文（个人维护版）

这是基于 HMS-CPAP 上游 v9.2.3 的独立 fork。仅增加原生 Web 界面简体中文及部署文件；不改呼吸机数据解析、数据库结构、后台功能。现有其他语言可继续使用。初次打开会匹配浏览器语言，也可通过页面右上角语言菜单切换。中文 PDF（字体及后端报告文本）、AI 摘要、后台日志暂未汉化；PDF 沿用上游英文回退。界面翻译暂为试用版，请以原始设备数据和专业临床判断为准，不可用此软件作诊断或自行调整治疗参数。

## Dokploy（从 Git 构建）

1. 新建 Project → Docker Compose 服务；GitHub/Public Git URL 选择 `https://github.com/Cheukfung/hms-cpap`，分支 `master`，Compose Path `./compose.dokploy.yml`。
2. 环境变量 `TZ=Asia/Shanghai`；使用默认 SQLite 和 BMC 本地目录。默认只绑定宿主机 `127.0.0.1:8893`；如果要从可信局域网访问，将 `HMS_CPAP_BIND_IP` 设为服务器实际内网 IP。需要远程访问时，请先配置私有 VPN 或有身份验证的反向代理；**不要将未经身份验证的 HMS-CPAP 暴露至公网**。
3. Deploy，等待镜像构建、健康检查通过，打开 Setup 完成机器配置。用户可按需开启 Dokploy Auto Deploy（Git push 触发）。`hms_cpap_config` 和 `hms_cpap_data` 是持久卷，不随重新部署消失。需要迁移现有实例时，先停止旧实例的写入并备份整个 `/config`、`/data`，不要让两实例写同一数据库。
4. `Dockerfile.zh` 使用上游同版本且固定 digest 的 amd64/arm64 预构建镜像，替换前端资源，不重新编译或更改原解析器。若使用 GHCR 镜像代理，可设 `HMS_CPAP_BASE_IMAGE=ghcr-mirror.example.com/hms-homelab/hms-cpap:9.2.3@sha256:3004d61ec7ec517d4256fd00ef4cb247b0c31cc4ed64584963d3a6e68810b176`（代理必须提供相同 digest）。

## Synology 使用（可选）

本仓库不自动迁移既有 NAS 实例。可在支持 Docker 的机器上 `docker build -f Dockerfile.zh -t hms-cpap-zh:9.2.3 .`，将镜像加载到 NAS 后，在现有 Compose 中只替换 `image` 为 `hms-cpap-zh:9.2.3`（保留原有 volumes、权限组、端口、环境变量）。操作前先备份，保留原镜像供恢复。

## 本地校验

```sh
cd frontend
npm ci
npm run i18n:gen
npm test
npm run build -- --configuration production
```

上游英语字典是源，中文文件保留对应的键、插值占位符。跟随下一次上游升级时，同步缺失字典键并更新 `Dockerfile.zh` 中固定的基础镜像版本和 digest，务必用同一版本前端和后端。上游许可证与声明完整保留。
