# PAL3Web 变更记录

## v0.1.0 · 2026-12-26

- 首次公开发行，使用用户提供的本传游戏数据及原版模型。
- 增加 Windows x64 首次联网的便携启动器和 Linux x86-64 Docker 本地构建。默认只允许本机访问。存档由用户在浏览器中选择文件导入。
- 补充[资源范围](ASSETS.md)、[存档迁移与排错](DEPLOY.md)、[依赖源码索引](upstream-sources.json)、[安全反馈](SECURITY.md)和[贡献流程](CONTRIBUTING.md)。增加问题、建议和合并请求模板。
- Linux 启动器关闭 Buildx 对上级 Git 仓库的来源采集，保留构建证明。
