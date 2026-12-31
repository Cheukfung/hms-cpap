# HMS-CPAP 简体中文（个人维护版）

这是基于 HMS-CPAP 上游 v9.2.3 的独立 fork。仅增加原生 Web 界面简体中文及部署文件；不改呼吸机数据解析、数据库结构、后台功能。现有其他语言可继续使用。初次打开会匹配浏览器语言，也可通过页面右上角语言菜单切换。中文界面增加基于当晚结构化记录的本地中文数据摘要（不是 AI 推断）；原始离线 AI 摘要及其他自动分析仍能展开查看，模型输出语言不变。中文 PDF（字体及后端报告文本）及后台日志仍未汉化；PDF 沿用上游英文回退。界面翻译以呼吸机治疗场景为准，请以原始设备数据和专业临床判断为准，不可用此软件作诊断或自行调整治疗参数。

## Dokploy（从 Git 构建）

1. 新建 Project → Docker Compose 服务；GitHub/Public Git URL 选择 `https://github.com/Cheukfung/hms-cpap`，分支 `master`，Compose Path `./compose.dokploy.yml`。
2. 环境变量 `TZ=Asia/Shanghai`；使用默认 SQLite 和 BMC 本地目录。默认只绑定宿主机 `127.0.0.1:8893`；如果要从可信局域网访问，将 `HMS_CPAP_BIND_IP` 设为服务器实际内网 IP。需要远程访问时，请先配置私有 VPN 或有身份验证的反向代理；**不要将未经身份验证的 HMS-CPAP 暴露至公网**。
3. Deploy，等待镜像构建、健康检查通过，打开 Setup 完成机器配置。用户可按需开启 Dokploy Auto Deploy（Git push 触发）。`hms_cpap_config` 和 `hms_cpap_data` 是持久卷，不随重新部署消失。需要迁移现有实例时，先停止旧实例的写入并备份整个 `/config`、`/data`，不要让两实例写同一数据库。
4. `Dockerfile.zh` 使用上游同版本且固定 digest 的 amd64/arm64 预构建镜像，替换前端资源，不重新编译或更改原解析器。若使用 GHCR 镜像代理，可设 `HMS_CPAP_BASE_IMAGE=ghcr-mirror.example.com/hms-homelab/hms-cpap:9.2.3@sha256:3004d61ec7ec517d4256fd00ef4cb247b0c31cc4ed64584963d3a6e68810b176`（代理必须提供相同 digest）。

## GitHub Actions 预构建镜像与群晖

每次 master 分支的前端或镜像配置变更，Actions 先校验翻译、构建并启动测试容器，再发布 amd64/arm64 镜像至 GHCR。镜像名称 `ghcr.io/cheukfung/hms-cpap:latest`；版本标签如 `9.2.3-zh`，也可使用 `sha-<完整提交 SHA>` 固定到指定构建。

- 群晖已有 HMS-CPAP 项目：先备份 `/config`、`/data`，然后只需替换 Compose 文件的 `image` 为 `ghcr.io/cheukfung/hms-cpap:9.2.3-zh`，或使用你的 GHCR 镜像代理对应地址（保持其他 volumes、权限组、端口、环境变量及 SD 卡复制路径不变）。拉取新版镜像并重新创建容器；保留原镜像供回滚。
- Dokploy 使用预构建镜像：选择本仓库的 `compose.image.yml`，不再编译前端。默认以本机回环地址绑定，仍不要裸露至公网。GitHub Actions 完成镜像发布后再部署。

本仓库不会自动接触或迁移既有 NAS 的医疗数据。

## 本地校验

```sh
cd frontend
npm ci
npm run i18n:gen
npm test
npm run build -- --configuration production
```

上游英语字典是源，中文文件保留对应的键、插值占位符。跟随下一次上游升级时，同步缺失字典键并更新 `Dockerfile.zh` 中固定的基础镜像版本和 digest，务必用同一版本前端和后端。上游许可证与声明完整保留。
