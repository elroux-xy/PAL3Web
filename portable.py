"""Windows portable launcher. Keep all mutable state outside the installation."""
import ctypes
from ctypes import wintypes
import hashlib
import json
import logging
import os
from pathlib import Path
import socket
import sys
import tempfile
import threading
import time
from urllib.request import build_opener, ProxyHandler, urlopen
import uuid
import webbrowser
from zipfile import ZipFile

from deployment import alternative, check_ffmpeg, endpoint, validate_game

ROOT = Path(__file__).resolve().parent
STATE = Path(os.environ.get("PAL3WEB_HOME") or Path(os.environ["LOCALAPPDATA"]) / "PAL3Web").resolve()
CONFIG = STATE / "settings.json"
ACTIVE = STATE / "active.json"


def browse():
    class BrowseInfo(ctypes.Structure):
        _fields_ = [("hwndOwner", wintypes.HWND), ("pidlRoot", ctypes.c_void_p),
                    ("pszDisplayName", wintypes.LPWSTR), ("lpszTitle", wintypes.LPCWSTR),
                    ("ulFlags", wintypes.UINT), ("lpfn", ctypes.c_void_p),
                    ("lParam", wintypes.LPARAM), ("iImage", ctypes.c_int)]

    shell, ole = ctypes.windll.shell32, ctypes.windll.ole32
    shell.SHBrowseForFolderW.restype = ctypes.c_void_p
    title = "请选择仙剑三本传目录（包含 basedata、scene 和 music）"
    # The shell writes a display name into this buffer. LPWSTR fields
    # require a pointer, and the writable storage must outlive the call.
    display = ctypes.create_unicode_buffer(260)
    info = BrowseInfo(None, None, ctypes.cast(display, wintypes.LPWSTR), title, 0x51)
    result = ole.OleInitialize(None)
    try:
        item = shell.SHBrowseForFolderW(ctypes.byref(info))
        if not item:
            return None
        try:
            buf = ctypes.create_unicode_buffer(260)
            if shell.SHGetPathFromIDListW(ctypes.c_void_p(item), buf):
                return Path(buf.value)
            raise OSError("路径过长或无法读取")
        finally:
            ole.CoTaskMemFree(ctypes.c_void_p(item))
    finally:
        if result >= 0:
            ole.OleUninitialize()


def save(path, value):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf8")
    temp.replace(path)


def checksum(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def install_encoder():
    lock = json.loads((ROOT / "windows.lock.json").read_bytes())
    binary = lock["ffmpeg"]
    name = binary["wheel"]
    source = lock["wheels"][name]
    target = STATE / ("ffmpeg-" + binary["sha256"][:16] + ".exe")
    if not target.is_file() or checksum(target) != binary["sha256"]:
        wheel = ROOT / "dependencies" / name
        if not wheel.is_file():
            wheel = STATE / name
        with tempfile.TemporaryDirectory(dir=STATE) as temp:
            if not wheel.is_file():
                print("正在从 PyPI 获取本机转码器，离线可预先放置", wheel, flush=True)
                wheel = Path(temp) / name
                with urlopen(source["url"], timeout=60) as reply, wheel.open("xb") as dest:
                    while block := reply.read(1024 * 1024):
                        dest.write(block)
                        if dest.tell() > 64 * 1024 * 1024:
                            raise ValueError("下载文件大小异常")
            if checksum(wheel) != source["sha256"]:
                raise ValueError("转码器安装文件校验失败")
            staged = Path(temp) / "ffmpeg.exe"
            with ZipFile(wheel) as archive:
                staged.write_bytes(archive.read(binary["member"]))
            if checksum(staged) != binary["sha256"]:
                raise ValueError("转码器校验失败")
            staged.replace(target)
    os.environ["IMAGEIO_FFMPEG_EXE"] = str(target)
    check_ffmpeg()


def settings(configure):
    new = configure or not CONFIG.is_file()
    if new:
        selection = os.getenv("PAL3_DIR") or browse()
        if not selection:
            raise ValueError("已取消选择")
        game = Path(selection).resolve()
        if (game / "PAL3").is_dir():
            game = game / "PAL3"
        config = dict(PAL3_DIR=str(game), PAL3_PORT=os.getenv("PAL3_PORT", "8313"),
                      PAL3_LAN_HOSTS=os.getenv("PAL3_LAN_HOSTS", ""))
    else:
        config = json.loads(CONFIG.read_bytes())
        game = Path(config["PAL3_DIR"]).resolve()
    if STATE.is_relative_to(game) or game.is_relative_to(STATE):
        raise ValueError("配置和缓存目录必须与原版目录分开")
    validate_game(game)
    for key in ("PAL3_DIR", "PAL3_PORT", "PAL3_LAN_HOSTS"):
        os.environ[key] = config[key]
    os.environ["PAL3_DATA_DIR"] = str(STATE)
    return config, new


def ready(port):
    url = f"http://127.0.0.1:{port}/"
    opener = build_opener(ProxyHandler({}))
    for _ in range(100):
        try:
            with opener.open(url+"healthz", timeout=1) as result:
                if result.status == 200 and json.load(result).get("packs"):
                    print("PAL3Web 已就绪", url, flush=True)
                    if os.getenv("PAL3WEB_NO_BROWSER") != "1":
                        webbrowser.open(url)
                    return
        except (OSError, ValueError):
            pass
        time.sleep(.2)
    raise RuntimeError("未通过启动检查，请查看日志")


def running(action):
    if action == "configure":
        raise ValueError("请先停止当前服务")
    for _ in range(100):
        if ACTIVE.exists():
            info = json.loads(ACTIVE.read_bytes())
            if action == "stop":
                (STATE / ("stop-" + uuid.UUID(info["instance"]).hex)).touch()
                for _ in range(100):
                    if not ACTIVE.exists():
                        print("服务已停止")
                        return
                    time.sleep(.2)
                raise RuntimeError("等待停止超时")
            print("已有实例")
            return ready(info["port"])
        time.sleep(.2)
    raise RuntimeError("已有操作正在进行，请稍后重试")


def serve(listener, port):
    import uvicorn
    import server
    service = uvicorn.Server(uvicorn.Config(server.app, loop="asyncio:SelectorEventLoop",
                                           proxy_headers=False, log_config=None, access_log=False))
    instance = uuid.uuid4().hex
    flag = STATE / ("stop-" + instance)

    failed = threading.Event()

    def monitor():
        try:
            ready(port)
            while not flag.exists():
                time.sleep(.2)
        except Exception:
            failed.set()
            logging.exception("服务未就绪")
        service.should_exit = True

    save(ACTIVE, dict(instance=instance, port=port))
    try:
        threading.Thread(target=monitor, daemon=True).start()
        service.run(sockets=[listener])
        if not service.started or failed.is_set():
            raise RuntimeError("服务启动失败")
    finally:
        ACTIVE.unlink(missing_ok=True)
        flag.unlink(missing_ok=True)


def main(action):
    import msvcrt
    if action not in ("start", "stop", "configure"):
        raise ValueError("未知操作")
    if os.environ.get("PAL3_DIR") and STATE.is_relative_to(Path(os.environ["PAL3_DIR"]).resolve()):
        raise ValueError("数据目录与游戏目录重叠")
    STATE.mkdir(parents=True, exist_ok=True)
    with (STATE / "service.lock").open("a+b") as lock:
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            return running(action)
        ACTIVE.unlink(missing_ok=True)
        if action == "stop":
            print("服务未运行")
            return
        config, new = settings(action == "configure")
        host, port, _ = endpoint()
        if host == "0.0.0.0":
            print("已显式开启局域网监听，服务无登录保护，仅限可信网络。")
        with socket.socket() as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            try:
                listener.bind((host, port))
            except OSError:
                if not new:
                    raise ValueError(f"原端口 {port} 不可用，请释放端口或重新配置。存档随端口隔离。")
                next_port = alternative(host, port)
                if input(f"端口 {port} 不可用，改用 {next_port} 并保存？[y/N] ").lower() != "y":
                    raise ValueError("已取消，原配置保留")
                port = next_port
                listener.bind((host, port))
                config["PAL3_PORT"] = os.environ["PAL3_PORT"] = str(port)
            if new:
                save(CONFIG, config)
            if action == "configure":
                print("已保存设置，请双击 start.bat")
                return
            logging.basicConfig(filename=STATE / "server.log", encoding="utf8", level=logging.INFO)
            install_encoder()
            serve(listener, port)


if __name__ == "__main__":
    try:
        main(sys.argv[1] if len(sys.argv) > 1 else "start")
    except Exception as exc:
        logging.exception("启动或控制失败")
        sys.exit(f"操作失败，请检查本传目录、权限和转码器。{exc}\n配置与日志目录 {STATE}")
