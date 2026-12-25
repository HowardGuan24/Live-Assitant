"""Windows x64 bootstrap. Run from start-windows.cmd with uv-managed CPython."""
from pathlib import Path
import argparse, csv, hashlib, os, platform, shutil, subprocess, sys, tempfile, urllib.request

ROOT = Path(__file__).resolve().parent
APP = ROOT / "主播版"
BASE = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "Yingchang"
MODELS = Path(os.environ.get("YING_MODELS", BASE / "models")).resolve()
ENV = Path(os.environ.get("YING_ENV", BASE / "win-py312")).resolve()
PY = ENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
FILES = {
    "tokens.txt": "f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc",
    "model.int8.onnx": "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51",
}
URL = "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/"

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def assets():
    MODELS.mkdir(parents=True, exist_ok=True)
    for name, expected in FILES.items():
        target = MODELS / name
        if target.exists() and digest(target) == expected:
            continue
        print("正在下载并校验", name, flush=True)
        with tempfile.TemporaryDirectory(dir=MODELS) as tmp:
            tmpfile = Path(tmp) / name
            try:
                with urllib.request.urlopen(URL + name, timeout=90) as r, tmpfile.open("wb") as f:
                    shutil.copyfileobj(r, f)
            except OSError as exc:
                raise SystemExit(f"下载失败。请检查 Hugging Face 网络连接，或将 {URL+name} 放入 {MODELS} 后重试。{exc}")
            if digest(tmpfile) != expected:
                raise SystemExit(f"{name} 校验失败，请检查网络后重试。")
            os.replace(tmpfile, target)

def prepare():
    if os.name == "nt" and platform.machine().lower() not in ("amd64", "x86_64"):
        raise SystemExit("请使用 Windows 10 或 11 x64。")
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            raise SystemExit(f"没有找到 {tool}。请安装含 ffprobe 的完整版 FFmpeg，将 bin 加入 PATH，重新打开终端。")
        subprocess.run([tool, "-version"], stdout=subprocess.DEVNULL, check=True)
    req = ROOT / "requirements-windows.txt"
    stamp = ENV / ".ying-ready"
    if not PY.exists():
        subprocess.run(["uv", "venv", "--python", "3.12", str(ENV)], check=True)
    if not stamp.exists() or stamp.read_text() != digest(req):
        print("正在安装本机转写和读屏组件…", flush=True)
        subprocess.run(["uv", "pip", "install", "--python", str(PY), "--only-binary", ":all:", "-r", str(req)], check=True)
        stamp.write_text(digest(req))
    assets()

def check(verify):
    sys.path[:0] = [str(APP), str(ROOT / "转写助手")]
    try:
        import mandarin, opencc, windows_ocr
        mandarin.engine()
        windows_ocr.engine()
    except (ImportError, OSError, RuntimeError) as exc:
        raise SystemExit(f"本机组件未能加载。请检查 Microsoft Visual C++ 2015–2022 x64 运行库及 Windows 版本。{exc}")
    print("语音转写、弹幕识别和 FFmpeg 就绪。无需登录即可完成此检查。", flush=True)
    if not verify:
        return
    import server
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp)
        file = "模拟输入.mp4"
        shutil.copyfile(ROOT / "验收/三分钟模拟直播.mp4", folder / file)
        server.save(folder, dict(mode="file", file=file))
        server.transcribe(folder)
        source = server.interaction_source(folder / file)
        lines = server.get(folder)["lines"]
    if not source or not lines:
        raise SystemExit("样片中未读到语音或互动，请检查转写及 OCR 依赖。")
    remaining = source["aligned"]["events"].copy()
    with (ROOT / "验收/发送记录.csv").open(encoding="utf-8-sig") as f:
        sent = list(csv.reader(f))[1:]
    count = 0
    for ts, _, msg in sent:
        hit = next((e for e in remaining if abs(e["t"]-float(ts)) <= 1 and e["msg"] == msg), None)
        if hit:
            count += 1
            remaining.remove(hit)
    print(f"读到发言 {len(lines)} 段，弹幕正文和时间匹配 {count}/{len(sent)}，额外读数 {len(remaining)}。")
    if count != len(sent) or remaining:
        raise SystemExit("与参考结果存在差异，请对照样片确认。")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--quiet", action="store_true")
    parser.add_argument("--agent", choices=("manual","codex","claude","codebuddy"))
    args = parser.parse_args()
    os.chdir(ROOT)
    os.environ.update(PYTHONDONTWRITEBYTECODE="1", PYTHONUTF8="1", PYTHONIOENCODING="utf-8", YING_WINDOWS="1", YING_MODELS=str(MODELS))
    if Path(sys.prefix).resolve() != ENV:
        prepare()
        return subprocess.call([str(PY), "-B", str(Path(__file__).resolve()), *sys.argv[1:]])
    if args.check or args.verify:
        check(args.verify)
        return 0
    return subprocess.call([str(PY), "-B", str(APP / "server.py"), *(["--quiet"] if args.quiet else []), *(["--agent",args.agent] if args.agent else [])])

if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        sys.exit(f"映场未能启动，请检查安装环境。{exc}")
    except KeyboardInterrupt:
        sys.exit(0)
