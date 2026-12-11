# CloudAndroid Platform · 服务器端多云手机与群控脚本平台

面向 **`x86_64` 无 GPU Linux 服务器（推荐同时运行 5–6 台云手机）** 构建的云手机管理、自研多屏墙一键群控与双模自动化脚本平台。

底层融合了 [heryandp/rooted-android-x86-docker](https://github.com/heryandp/rooted-android-x86-docker) 与 `ayasa520/redroid-script` 的镜像方案：
- **Android 12 (`64only`) + MindTheGapps (Google Play) + `libndk` ARM64 转译 + Magisk Root**
- **无需 `/dev/kvm`**，仅依赖 Linux 内核 `binder_linux` (`binderfs` + `memfd`)
- 同时提供**全量版（含 Play 商店）**与**轻量高密度版（无 GApps，省内存）**混跑模板，并在驱动层预留了 `AvdDriver` 扩展接口。

---

## 核心功能

1. **多云手机实例编排 (`backend/app/drivers/redroid.py`)**
   - 通过 Docker Engine API 动态创建/批量新建/启动/停止/重启/克隆/重置实例。
   - 所有云手机 ADB (`5555`) 隔离在 Docker 私有内网 `cloudandroid_net` 中，不对外网暴露。
   - 支持每台实例独立 `/data` 持久化卷、CPU/内存/分辨率/FPS 配额、设备型号/序列号指纹、独立 HTTP 代理、一键提取 **Google Play Protect GSF ID**、Magisk Root 检测与 **APK 批量分发安装**。

2. **自研多屏墙 + 一键群控 (`backend/app/streaming/` + `frontend/src/pages/WallPage.tsx`)**
   - **双层省 CPU 投屏**：多屏墙默认以低耗缩略流（可调 1–4 FPS）统一复用 WebSocket 推送；进入「单机精控」或「主控大屏」时按需拉起 `scrcpy-server` H.264 视频流，前端优先使用 **WebCodecs (`VideoDecoder`)**，纯 HTTP 访问时自动降级为 **`JMuxer` (MSE)**。
   - **一键群控**：主控机高清操控，选中的从机保持 `scrcpy-server` **`video=false, audio=false, control=true` 纯控制通道**（零视频编码 CPU 开销）；所有触控、滑动、按键、中文文本输入均做归一化坐标映射并并发广播，支持拟人随机延迟与坐标微偏抖动。

3. **双模脚本工作台 + 定时调度 (`backend/app/scripts/` + `frontend/src/pages/ScriptsPage.tsx`)**
   - **代码模式（Monaco Editor）**：支持 Python（自动注入 `ctx`：`click_text` / `wait_text` / `uiautomator2` / `su` Magisk Root / `screenshot`）与 Shell / ADB 脚本。
   - **可视化流程编排（React Flow）**：拖拽式动作/条件分支/循环/Root 命令节点，支持直接从目标云手机实时截图上点选拾取相对坐标。
   - **批量执行与 Cron 调度**：一键并发或错峰下发至多台云手机或设备分组，WebSocket 实时查看逐机日志与归档截图，支持标准 5 位 Cron 定时任务。

---

## 一、GitHub Actions 自动发布 + 1Panel 编排部署（推荐）

适合海外 Ubuntu 22.04 / 24.04 或 Debian 12 (`x86_64`) 服务器，全程免服务器源码编译：

### 1. 自动构建与发布镜像（GitHub Actions）
将仓库推送到 GitHub（公开仓库可免费使用 GHCR）：
- 推送到 `main` 分支：自动测试并发布 `latest` 镜像（前后端 `backend` / `frontend`）。
- 推送 `v*` 标签（如 `git tag v1.0.0 && git push origin v1.0.0`）：自动发布带版本号的镜像、生成 **GitHub Release** 并自动附带填好镜像地址的 `docker-compose.1panel.yml` 与 `init-host-binder.sh`。
- **Redroid 底包镜像自动检测构建**：首次发布时自动构建并推送 Full（Play + `libndk` + Magisk）与 Lite（`libndk` + Magisk）镜像到 GHCR；后续普通发版检测到已存在会自动跳过，需要升级 Magisk / GApps 时可在 GitHub Actions 手动运行并勾选 `force_rebuild_redroid`。
- *首次发布后提示*：在 GitHub 仓库右侧 **Packages** 中确认生成的 `*-backend`、`*-frontend`、`*-redroid` 三个包可见性为 **Public**，1Panel 即可免登录直接拉取。

### 2. 宿主机一次性开启 `binder_linux`（仅首次执行）
```bash
chmod +x init-host-binder.sh
sudo ./init-host-binder.sh
# 可选：也可以提前预拉取 Redroid 镜像（不传则在网页首次新建云手机时自动拉取）
# sudo ./init-host-binder.sh --pull-redroid ghcr.io/<你的用户名小写>/<仓库名小写>
```

### 3. 在 1Panel 编排部署
1. 进入 1Panel **「容器 → 编排 → 创建编排」**，粘贴 GitHub Release 附件中的 `docker-compose.1panel.yml`（或仓库中的 `deploy/docker-compose.1panel.yml`）。
2. 在 1Panel 编排的**环境变量**框中配置（务必修改默认密码和密钥）：
   ```env
   ADMIN_USERNAME=admin
   ADMIN_PASSWORD=请替换为强密码
   JWT_SECRET=请替换为至少32位随机字符串
   ```
3. 启动编排后，在 1Panel **「网站 → 创建网站 → 反向代理」** 绑定域名，反代地址填 `http://127.0.0.1:8080`，开启 **HTTPS**，并在「配置文件」中确认包含以下关键参数以保障投屏低延迟与大 APK 上传：
   ```nginx
   client_max_body_size 512m;
   proxy_buffering off;
   proxy_read_timeout 3600s;
   proxy_send_timeout 3600s;
   ```
4. 后续发版升级：只需在 1Panel 编排中更新 `APP_TAG`（或保持 `latest` 勾选重新拉取镜像）重建即可。

---

## 二、纯 Linux `x86_64` 服务器脚本一键部署（不使用 1Panel）

支持 **Ubuntu 22.04 / 24.04 LTS** 与 **Debian 12 (`x86_64`)**，无需 GPU 与 `/dev/kvm`。

```bash
# 1. 将本仓库上传或克隆到服务器
cd CloudAndroidPalfrom/deploy
chmod +x install-host.sh

# 2. 一键初始化宿主机内核 (binder_linux)、Docker、构建全量+轻量 Redroid 镜像、下载 scrcpy-server 并启动平台
sudo ./install-host.sh --build-full --build-lite

# 可选：若希望直接用浏览器 WebCodecs 最低延迟硬件解码，附加 --self-signed-tls 启用 HTTPS (:8443)
sudo ./install-host.sh --build-full --build-lite --self-signed-tls
```

部署完成后：
- HTTP 控制台：`http://<服务器IP>:8080`
- HTTPS 控制台（启用 `--self-signed-tls` 时）：`https://<服务器IP>:8443`
- 初始随机生成的管理员密码与配置见 `deploy/.env`。

### 5–6 台无 GPU 服务器推荐配额
| 服务器规格 | 推荐配置 |
|---|---|
| **16 核 / 24–32 GB RAM** | 4 台全量版（720×1280 @ 20FPS / 2304MB）+ 2 台轻量版（540×960 @ 15FPS / 1536MB），多屏墙预览设为 2 FPS |
| **8 核 / 16 GB RAM** | 2–3 台全量版 + 2–3 台轻量版（540×960 @ 15FPS） |

---

## 三、本地开发与演示（Windows / macOS，内置 `MockDriver`）

由于 Windows/macOS 本地不具备 Linux `binder_linux` 内核，默认启动 `DEVICE_DRIVER=mock` 模拟 5 台实时可交互云手机（支持多屏墙、群控同步、Root Shell、Python 脚本与可视化流程全链路调试）：

```powershell
# 1. 启动后端 (默认 http://127.0.0.1:8000)
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000

# 2. 另开终端启动前端 (http://127.0.0.1:5173)
cd frontend
pnpm dev
```

默认本地开发登录账号：`admin` / `admin123`。

---

## 四、安全与 Play Protect 注意事项

1. **绝不对外网暴露 ADB 5555 端口**：平台所有云手机仅挂载在私有 Docker 网桥 `cloudandroid_net` 内，外部仅通过带 JWT 鉴权的 Nginx / FastAPI 接口接入。
2. **Play Protect 认证**：若全量版云手机打开 Google Play 提示 *"Device is not certified"*，可在「单机精控 → Magisk & Play 认证」中一键提取 GSF Android ID，并在 [google.com/android/uncertified](https://www.google.com/android/uncertified/) 提交注册，等待数分钟后重启该云手机。
3. **Magisk Root 授权**：首次执行 `su` 命令时，可在云手机桌面打开 **Magisk** 应用确认授权策略并按需开启 Zygisk / DenyList。
