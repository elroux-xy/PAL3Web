# 参与 PAL3Web

感谢帮忙重现问题、改善文档和贡献代码。参与前请阅读[行为准则](CODE_OF_CONDUCT.md)和[资源边界](ASSETS.md)。只提交你有权按本项目 [GPL-3.0-only](LICENSE) 条款提供的内容。引入第三方内容时说明版本、出处、许可和修改，保留原有署名及声明。

## 反馈或提议

先搜索已有问题。用「报告问题」提供版本、平台、操作步骤、预期和实际结果。建议用「功能建议」说明场景及可验证的目标。请用虚构示例和资源编号，删去路径、地址、个人身份和凭据，无需上传截图、存档、完整日志或游戏文件。疑似漏洞只走[私密反馈](SECURITY.md)。

## 本地开发

在独立的源码目录中使用 Python 3.13 和虚拟环境。源码开发命令直接启动服务，不读取便携启动器保存的设置。先确认所用端口空闲。以下路径仅为示例，改为自己的本传目录。

Linux x86-64 开发环境可使用带摘要的依赖清单。

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install --require-hashes -r linux.lock
.venv/bin/python -B -m unittest discover -s tests
export PAL3_DIR=/games/PAL3
.venv/bin/python -B -m unittest discover -s tests
.venv/bin/python -B -X utf8 server.py --open
```

Windows PowerShell 使用开发用 Python 和 [requirements.txt](requirements.txt)，便携版的嵌入式运行时只用于运行部署包。

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -B -m unittest discover -s tests
$env:PAL3_DIR = 'D:\Games\PAL3'
.\.venv\Scripts\python.exe -B -m unittest discover -s tests
.\.venv\Scripts\python.exe -B -X utf8 server.py --open
```

未配置游戏数据时只运行不依赖本传的测试，其余跳过。没有游戏数据时可省去设置路径和后续步骤。配置后再次运行，确认资源测试未跳过。使用独立浏览器配置验证改动，避免覆盖日常进度。服务默认监听本机 8313，可通过 `PAL3_PORT` 更换端口。按 Ctrl+C 停止。默认缓存在源码目录的 `.cache`。

按下文的构建说明可从经过校验的源码重建两个部署包。`SOURCES.sha256` 记录特定版本的输入。开发时改过文件会使校验失败，这是预期行为。请在未改动的发行源码中复现打包，不要删除校验。维护者在审查改动后更新清单。

## 提交修改

1. Fork 后从最新 `main` 建分支。每个 PR 聚焦一个问题。注明对应 Issue、行为变化、测试结果、跳过项及存档兼容性。不要提交自动生成的运行环境或本地配置。
2. 修改游戏行为时分清本传和《问情篇》。优先提供本传资源编号、场景和观察结果。注明参考实现及差异，测试用最小合成数据。文档和依赖变化一并更新相关说明。
3. 提交前用 `git diff --cached --check` 和 `git diff --cached` 查看暂存内容。确认提交者信息适合公开，检查文件名和提交说明。发现误提交的凭据请先撤销凭据并按[安全说明](SECURITY.md)处理。
4. 提交 PR，等待维护者审查与测试。合并和版本发布由维护者处理，采纳的贡献保留署名。无需给工作流提供密钥、运行机器或游戏资源。

## 部署维护与排错

日常安装、模型包和旧版更新见[部署说明](DEPLOY.md)。以下内容供维护部署和复现构建时使用。

### Windows 运行环境

- 首次启动会按[锁定清单](windows.lock.json)从 Python 官网下载嵌入式 CPython 3.14.11，再从 PyPI 获取 19 个 wheel。每项都检查 SHA-256，通过后在程序目录下创建 `runtime`，下载缓存保存在 `dependencies`。不要把这个目录放到游戏目录里。准备完成后选择本传目录，等待本机转码器校验和健康检查，浏览器自动打开。保持启动窗口运行。重复启动复用已有实例。
- 离线安装可提前在解压后的 `PAL3Web` 下建立 `dependencies`，按清单的 `python.url` 下载并保存为 `python.zip`，按 `wheels` 下载全部文件且保留每个键指定的文件名。文件需与锁定版本完全一致。启动器还会检查从 imageio-ffmpeg wheel 提取的转码程序摘要。缺文件时尝试联网，校验失败请移走对应的损坏文件后重试，勿关闭系统防护。
- 双击 `stop.bat` 请求当前数据目录的服务正常退出。更换游戏目录、端口或访问范围前先停止本实例，双击 `configure.bat` 重新选择，再启动。

Windows 程序已在 Wine 隔离环境中运行，PowerShell 下载和校验单独测试。尚未验证原生 Windows 文件夹选择与默认浏览器唤起。

数据目录默认为 `%LOCALAPPDATA%\PAL3Web`，包含 `settings.json`、`server.log`、转码器和 `.cache`。新版本解压到新目录，停止旧服务后启动新版本。回退时反向操作。卸载可在停止后移除解压目录，自行决定是否保留数据目录。

### Linux 容器管理

镜像锁定 Python 基础镜像摘要及 [18 份依赖](linux.lock)的版本和哈希。使用 host 网络，程序按配置监听。容器按当前普通用户身份运行，禁用提权，根文件系统与游戏挂载只读，缓存单独写入。Docker 重启后按 `unless-stopped` 恢复服务。

| 操作 | 命令 |
| --- | --- |
| 只构建镜像 | `./start.sh build` |
| 启动，等待健康检查 | `./start.sh` |
| 重启现有服务 | `./start.sh restart` |
| 停止并移除本项目容器，保留配置和缓存 | `./start.sh stop` |
| 停止后重新选择目录和端口 | `./start.sh configure` |
| 重建并启动当前目录的版本 | `./start.sh update` |

默认数据目录是 `$XDG_DATA_HOME/pal3web`，未设置时用 `$HOME/.local/share/pal3web`。其中 `settings` 按行保存路径、端口和主机列表，`data/.cache` 用于缓存。项目名根据数据目录生成。升级或回滚时保留原数据目录，先在旧版本执行 stop，进入目标版本目录执行 update。请勿对不同版本同时启动同一份配置。

使用 `./start.sh` 构建时，启动器设置 `BUILDX_GIT_INFO=false` 和 `BUILDX_GIT_LABELS=false`，避免 Buildx 把解压位置上级仓库的来源和版本写入构建证明或标签。手动调用 Docker 构建时也请设置这两个变量。请在独立目录解压，避免分享本机镜像、构建日志和运行数据。

### 本地配置

- 两端均可用环境变量 `PAL3WEB_HOME` 指定独立数据目录，启动、停止和更新必须用同一个值。不要放在原版或程序目录中。
- 首次配置或执行 configure 时，`PAL3_DIR` 指定游戏目录，`PAL3_PORT` 指定 1024 到 65535 的端口。已有配置优先，端口更换后注意存档来源。
- 局域网仅适合可信环境。配置时显式设置 `PAL3_LAN_HOSTS` 为本机实际使用的 IPv4 地址或域名，多个以逗号隔开。例如在 Linux 停止后执行 `PAL3_LAN_HOSTS=play.example.test ./start.sh configure`，将示例替换为实际地址。Windows 可在命令提示符设置变量后运行 `configure.bat`。不接受通配符。开启后监听全部 IPv4 接口，同时校验 Host。将变量清空后再次配置恢复本机模式。没有内置登录保护，主机名校验不能隔离访问者。不要将服务直接暴露到公网。脚本不修改防火墙。
- 两个系统都应先查看启动窗口提示。目录必须完整、可读，数据目录可写。Linux 挂载要求当前用户具备读取权限。端口被占用时不要停止其他程序来强占端口。

### 在 Linux 本地重建部署包

使用经过校验的完整源码和 Python 3.13 标准库，无需游戏数据。输出目录必须位于源码树外且尚不存在。

```sh
sha256sum -c SOURCES.sha256
python3 -I -B pack.py --out ../artifacts
(cd ../artifacts && sha256sum -c SHA256SUMS.txt)
```

部署包仅包含经 `SOURCES.sha256` 校验的源码、说明和构建配方。构建器逐项回读 ZIP 和 TAR.GZ，默认不联网。两端的运行库都由用户端准备。`--deps` 用于在本地生成含运行库的私有测试包，不用于发行。请勿分享运行后的目录或数据目录。依赖及对应源码见[第三方说明](THIRD_PARTY_NOTICES.md)。

### 存档与备份

进度保存在浏览器当前配置的本地存储中。协议、主机或端口变动都会切换来源，例如同一台机器的 `localhost` 和 `127.0.0.1` 使用不同存储。无痕模式结束、清理网站数据、浏览器回收存储可能造成进度丢失。更新程序、改访问范围或卸载前，先在原地址按[首页步骤](README.md)导出，保留独立副本。

- 「全部导出」会汇总当前模式下可读取的记录。留意回退与跳过条数。如有需要，单独「导出备份」。有上次备份的栏位也可以预览后「恢复备份」。
- 「旧的回忆 → 存档管理 → 导入文件」接受网页 JSON 或本传 ARC。可以同时选择与 ARC 同名的截图，缺少截图也能导入。文件在本机浏览器解析，批量导入前逐一检查目标和覆盖提示。程序不会扫描服务器上的个人存档目录。
- 剧情测试的网页存档单独管理，只接受相应的 JSON。正式剧情请在「进入游戏」中恢复。若看不到旧进度，先检查原浏览器配置和完整地址，避免写入覆盖。

### 常见问题

| 现象 | 先检查 |
| --- | --- |
| 找不到资源或读不到某一场景 | 对照[目录示例](ASSETS.md)，确认选择了完整本传、路径可读，且没有把程序和数据目录放进游戏目录 |
| 端口占用或页面打不开 | 查看启动器实际地址和日志。先备份进度，停止本程序后重新配置，例如 Linux 运行 `PAL3_PORT=8413 ./start.sh configure` 再启动 |
| 局域网提示 Invalid host header | 将浏览器实际使用的主机名或 IPv4 加入允许列表，重新配置并启动。只填主机部分，勿填协议、路径或端口。不要关闭校验 |
| 无画面、无声音或视频等待时间长 | 确认 WebGL 2 和硬件加速可用，点击页面允许播放。首次转码时查看日志、可用空间及转码器校验结果 |
| 下载失败或摘要不匹配 | 检查网络、文件名和版本。仅从清单指定来源获取，校验通过再使用。不要跳过校验或关闭系统防护 |
| 断网后部分内容不可用 | 本地缓存按需建立。保持浏览器能连接服务，等待网络恢复后重试。局域网普通 HTTP 可能不支持 Service Worker 等功能 |

### 校验与开发

先确认源码或构建产物来自可信渠道。对照同一版本的 `SHA256SUMS.txt`，在 Windows PowerShell 运行 `Get-FileHash .\PAL3Web-v0.1.8-Windows-x64.zip -Algorithm SHA256`，或在 Linux 运行 `sha256sum PAL3Web-v0.1.8-Linux-Docker.tar.gz`。摘要可以发现文件变化，来源可信度需要另行确认。请勿以管理员身份运行不明启动器。
