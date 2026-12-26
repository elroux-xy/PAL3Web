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

Windows PowerShell 使用开发用 Python 和 [requirements.txt](requirements.txt)，便携版的嵌入式运行时只用于运行预览包。

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -B -m unittest discover -s tests
$env:PAL3_DIR = 'D:\Games\PAL3'
.\.venv\Scripts\python.exe -B -m unittest discover -s tests
.\.venv\Scripts\python.exe -B -X utf8 server.py --open
```

未配置游戏数据时只运行不依赖本传的测试，其余跳过。没有游戏数据时可省去设置路径和后续步骤。配置后再次运行，确认资源测试未跳过。使用独立浏览器配置验证改动，避免覆盖日常进度。服务默认监听本机 8313，可通过 `PAL3_PORT` 更换端口。按 Ctrl+C 停止。默认缓存在源码目录的 `.cache`。

按[构建说明](DEPLOY.md)可从经过校验的源码重建两个预览包。`SOURCES.sha256` 记录特定版本的输入。开发时改过文件会使校验失败，这是预期行为。请在未改动的发行源码中复现打包，不要删除校验。维护者在审查改动后更新清单。

## 提交修改

1. Fork 后从最新 `main` 建分支。每个 PR 聚焦一个问题。注明对应 Issue、行为变化、测试结果、跳过项及存档兼容性。不要提交自动生成的运行环境或本地配置。
2. 修改游戏行为时分清本传和《问情篇》。优先提供本传资源编号、场景和观察结果。注明参考实现及差异，测试用最小合成数据。文档和依赖变化一并更新相关说明。
3. 提交前用 `git diff --cached --check` 和 `git diff --cached` 查看暂存内容。确认提交者信息适合公开，检查文件名和提交说明。发现误提交的凭据请先撤销凭据并按[安全说明](SECURITY.md)处理。
4. 提交 PR，等待维护者审查与测试。合并和版本发布由维护者处理，采纳的贡献保留署名。无需给工作流提供密钥、运行机器或游戏资源。
