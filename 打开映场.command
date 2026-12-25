#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin:/Applications/Codex.app/Contents/Resources:$PATH"
fail(){ echo "映场未启动。$1"; exit 1; }
[[ "$(uname -m)" == arm64 ]] || fail "当前版本需要 Apple 芯片的 Mac。"
[[ -d /Applications/Google\ Chrome.app || -d "$HOME/Applications/Google Chrome.app" ]] || fail "请先安装 Google Chrome。"
deps=()
command -v uv >/dev/null || deps+=(uv)
if ! command -v ffmpeg >/dev/null || ! command -v ffprobe >/dev/null; then deps+=(ffmpeg); fi
if (( ${#deps} )); then
  command -v brew >/dev/null || fail "缺少 ${deps[*]}。请用本机 AI 助手 打开解压后的文件夹，按「GUIDE.md」准备环境。"
  echo "正在通过 Homebrew 安装 ${deps[*]}…"
  brew install "${deps[@]}"
fi
base="$HOME/Library/Application Support/Yingchang"
export YING_MODELS="${YING_MODELS:-$base/models}"
envdir="${YING_ENV:-$base/env-v1}"
PY="$envdir/bin/python"
mkdir -p "$YING_MODELS"
if [[ ! -x "$PY" || ! -f "$envdir/.ready" ]]; then
  echo "首次打开，正在准备本机中文转写环境…"
  uv venv --python 3.12 --allow-existing "$envdir"
  uv pip install --python "$PY" 'numpy==2.5.5' 'sherpa-onnx==2.0.4' 'silero-vad==6.3' 'torch==2.15.0' 'opencc-python-reimplemented==0.1.7'
  "$PY" -c 'import silero_vad,sherpa_onnx,torch,numpy,opencc'
  touch "$envdir/.ready"
fi
get_model(){
  local name="$1" hash="$2" dest="$YING_MODELS/$1"
  if [[ ! -f "$dest" || "$(shasum -a 256 "$dest" | cut -c1-64)" != "$hash" ]]; then
    echo "下载中文识别文件 $name …"
    curl -fL --retry 3 --connect-timeout 20 --progress-bar "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/$name" -o "$dest.part"
    [[ "$(shasum -a 256 "$dest.part" | cut -c1-64)" == "$hash" ]] || fail "下载文件校验失败，请重新打开。"
    mv "$dest.part" "$dest"
  fi
}
get_model tokens.txt f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc
get_model model.int8.onnx c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51
if [[ "${YING_CHECK:-}" == 1 ]]; then
 PYTHONPATH=转写助手 "$PY" -B -c 'import mandarin; mandarin.engine(); print("转写环境就绪")'
 exit 0
fi
exec "$PY" -B 主播版/server.py "$@"
