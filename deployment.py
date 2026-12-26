"""Shared checks for the two local launchers. No directory is created on import."""
import ipaddress
import os
from pathlib import Path
import re
import socket
import subprocess
import sys


def endpoint():
    port = int(os.getenv("PAL3_PORT", "8313"))
    if not 1024 <= port <= 65535:
        raise ValueError("请选择 1024 至 65535 的端口")
    extra = os.getenv("PAL3_LAN_HOSTS", "").strip().lower()
    allowed = ["localhost", "127.0.0.1"]
    if extra:
        for host in extra.split(","):
            host = host.strip()
            if re.fullmatch(r"[0-9.]+", host):
                address = ipaddress.IPv4Address(host)
                if address.is_unspecified or address.is_loopback or address.is_multicast:
                    raise ValueError("请输入实际使用的局域网 IPv4 地址")
            elif (len(host) > 253 or "." not in host or not all(
                    re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", x)
                    for x in host.split("."))):
                raise ValueError("请输入具体的主机名或 IPv4 地址，多个用逗号隔开")
            allowed.append(host)
    return ("0.0.0.0" if extra else "127.0.0.1"), port, allowed


def validate_game(root):
    from pal3.assets.cpk import index
    if not root.is_dir():
        raise ValueError("无法访问本传安装目录")
    files = {}
    for folder in root.iterdir():
        if folder.name.lower() in ("basedata", "scene", "music") and folder.is_dir():
            for file in folder.iterdir():
                if file.is_file() and file.resolve().is_relative_to(root.resolve()):
                    files[file.relative_to(root).as_posix().lower()] = file
    for name, marker in (("basedata/basedata.cpk", "role/101/c01.mv3"),
                         ("scene/q01.cpk", "q01.sce"), ("music/music.cpk", ".mp3")):
        if name not in files:
            raise ValueError(f"缺少 {name}，请选择含 basedata、scene 和 music 的本传安装目录")
        if not any(row.path.lower().endswith(marker) for row in index(files[name])):
            raise ValueError(f"{name} 内容不符合仙剑三本传，请检查游戏版本")


def probe(host, port):
    with socket.socket() as sock:
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        else:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind((host, port))


def alternative(host, port):
    for candidate in range(port+1, min(port+101, 65536)):
        try:
            probe(host, candidate)
            return candidate
        except OSError:
            continue
    raise OSError("未找到可用的相邻端口，请手动配置")


def check_ffmpeg():
    from imageio_ffmpeg import get_ffmpeg_exe
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    result = subprocess.run([get_ffmpeg_exe(), "-hide_banner", "-encoders"],
                            capture_output=True, check=True, timeout=30, creationflags=flags)
    if not all(codec in result.stdout for codec in (b"libvpx-vp9", b"libopus", b"libx264", b"aac")):
        raise ValueError("转码器缺少 VP9、Opus、H.264 或 AAC 支持")


def preflight():
    host, port, _ = endpoint()
    validate_game(Path(os.environ["PAL3_DIR"]))
    data = Path(os.environ["PAL3_DATA_DIR"])
    if not os.access(data, os.W_OK):
        raise PermissionError("请检查缓存目录的写入权限")
    check_ffmpeg()
    try:
        probe(host, port)
    except OSError:
        print(alternative(host, port))
        return 98
    return 0


if __name__ == "__main__":
    try:
        sys.exit(preflight())
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as exc:
        sys.exit(f"启动检查失败，请检查目录、资源版本、权限和转码器。{exc}")
