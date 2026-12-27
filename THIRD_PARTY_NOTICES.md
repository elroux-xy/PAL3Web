# 参考来源与依赖

Copyright © 2026 听剑阁项目贡献者。程序中有权许可的部分按 [GPL-3.0-only](LICENSE) 提供，不提供担保。游戏名称、数据和素材的权利属于相应权利人。

## 参考项目

- [Pal3.Unity · 274c6ad6](https://github.com/0x7c13/Pal3.Unity/tree/274c6ad6c5bac26af474efcfcf70abb1a3858409) 的 [GPLv3 许可](https://github.com/0x7c13/Pal3.Unity/blob/274c6ad6c5bac26af474efcfcf70abb1a3858409/LICENSE)涉及程序代码。本项目参考其本传资源解析、存档结构、迷宫、御剑和音效行为，在 Python 与 JavaScript 中实现。
- [Pal3.Unity v0.97 的 M10Timber](https://github.com/0x7c13/Pal3.Unity/blob/0d122080ab44d976942f2f4df3d2ff52f92d61b1/Assets/Scripts/Pal3.Game/Scene/M10Timber.cs) 提供古藤林装饰的摆放修正值。© 2026 Jiaqi (0x7c13) Liu，GPLv3。网页在 [forest.py](pal3/world/forest.py) 中按本传房间、网格和底高匹配并应用这些数据。
- [地图定义](https://github.com/0x7c13/Pal3.Unity/blob/274c6ad6c5bac26af474efcfcf70abb1a3858409/Assets/Scripts/Pal3.Game/GameSystems/WorldMap/WorldMapDefinition.cs) 的 38 行本传区域数据对应 [travel.py](pal3/world/travel.py) 中的区域表。网页程序使用自身的地图坐标和交互逻辑。
- [合成规则](https://github.com/0x7c13/Pal3.Unity/blob/274c6ad6c5bac26af474efcfcf70abb1a3858409/Assets/Scripts/Pal3.Game/GameSystems/Special/CraftingRules.cs) 的 8 组初始概率对应 [crafting.js](frontend/crafting.js)，两条材料补全规则用于 [game_data.py](pal3/game/game_data.py)。程序结合本机本传数据解析配方。
- [PAL3patch · f2547be](https://github.com/zhangboyang/PAL3patch/tree/f2547be779af3636dc048fc9907662328fd8b2ff) 的开发笔记和实现用于核对原版行为。没有随附补丁程序或参考仓库。

## 前端

[Three.js r180](https://github.com/mrdoob/three.js/tree/r180) 的 `three.core.min.js`、`three.module.min.js` 和 OrbitControls 随源码提供，保留 [MIT 许可及版权声明](frontend/vendor/three/LICENSE)。[上游源码与摘要索引](upstream-sources.json) 的 `three` 指向 npm 0.180.0 完整包。山水图标来自本项目的[矢量图](frontend/mark.svg)。游戏资源的取得与使用见[资源说明](ASSETS.md)。

## 各平台携带的内容

- 源码运行使用 [Python 依赖清单](requirements.txt)。Linux 包提供[构建配方](Dockerfile)与 [Linux 锁定清单](linux.lock)。用户本地拉取固定摘要的 Python 3.13.18 slim-trixie 镜像并安装 18 个包。归档不含容器镜像。基础系统各组件保留各自许可。
- Windows 部署包不附带 Python、DLL、wheel 或转码器。首次启动按 [Windows 锁定清单](windows.lock.json) 在本机安装 CPython 3.14.11 x64 嵌入式运行时及下表 19 个包。调整 `python314._pth` 搜索路径，省略 Mutagen 命令行手册和 FFmpeg 可执行文件。保留 `runtime/LICENSE.txt`、`runtime/packages` 下各库的 `.dist-info` 许可、元数据及随附的软件物料清单。
- CPython 适用 PSF-2.0 及所附历史和第三方声明。请查阅 [Python 许可](https://docs.python.org/3.14/license.html) 及索引中的 `python` 源码和 `pythonSpdx` 嵌入式运行时组件清单。随附的 OpenSSL、libffi、SQLite、压缩库及 Microsoft 运行库等应分别核对其声明与分发条件。

## Python 包

以下版本对应本机安装。除 colorama 仅用于 Windows 外，两平台使用相同的包版本。许可列概括 Python 项目自身声明，原生扩展及捆绑库另见各发行文件附带的条款。

| 组件 | 版本 | 许可 |
| --- | --- | --- |
| annotated-doc | 0.0.7 | MIT |
| annotated-types | 0.8.0 | MIT |
| anyio | 4.16.0 | MIT |
| click | 8.5.1 | BSD-3-Clause |
| colorama | 0.4.6 | BSD-3-Clause |
| fastapi | 0.168.1 | MIT |
| h11 | 0.16.0 | MIT |
| idna | 3.22 | BSD-3-Clause |
| imageio-ffmpeg | 0.6.0 | BSD-2-Clause（Python 封装） |
| lzokay | 2.1.0 | MIT |
| mutagen | 1.48.1 | GPL-2.0-or-later |
| opentelemetry-api | 1.46.2 | Apache-2.0 |
| pillow | 13.0.0 | MIT-CMU |
| pydantic | 2.14.4 | MIT |
| pydantic_core | 2.50.5 | MIT |
| starlette | 1.11.2 | BSD-3-Clause |
| typing_extensions | 4.16.0 | PSF-2.0 |
| typing-inspection | 0.4.5 | MIT |
| uvicorn | 0.58.0 | BSD-3-Clause |

## 转码与对应源码

本机下载的 Windows 运行时的 `LICENSE.txt` 还包含 Microsoft 可分发代码的专门条件，适用于随附的运行库。请保留完整文本。Pillow 与 pydantic_core 的组件清单在各自的 `.dist-info/sboms` 目录下，其中可能列出可选功能及其许可，例如 FriBiDi 和 libimagequant。再分发前请结合实际生成的二进制、构建选项和源码复核这些条目。

Windows 在首次运行时从锁定的 imageio-ffmpeg wheel 校验并提取 FFmpeg 7.1，Linux 在本机构建时从对应 wheel 安装 FFmpeg 7.0.2。具体构建的许可、编解码库及配置请以该程序的 `-L`、`-version` 和 `-buildconf` 输出与相应上游声明为准。封装库的许可不覆盖 FFmpeg 二进制。

两个部署包内均有本项目源码、[构建脚本](pack.py)、启动脚本及[重建说明](CONTRIBUTING.md)。在[上游索引](upstream-sources.json)的 `sdists` 按包名和版本获取对应 PyPI 源码包，包括 Mutagen，用同条记录的 SHA-256 校验。锁定清单另列构建时使用的二进制包摘要。

如要再分发，须核对具体版本及所有附带组件的许可、署名、修改说明和对应完整源码交付要求。上游链接与摘要仅用于追溯。对需要随发行提供的源码、构建资料与许可文本，应另行备齐并保持可获取。
