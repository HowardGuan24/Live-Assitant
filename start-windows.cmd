@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
set "PYTHONDONTWRITEBYTECODE=1"
where uv.exe >nul 2>nul
if errorlevel 1 (
    echo Please install uv, reopen the terminal and try again.
    echo winget install --id astral-sh.uv -e
    goto fail
)
uv run --no-project --no-config --python 3.12 python -B windows_setup.py %*
if errorlevel 1 goto fail
popd
exit /b 0
:fail
popd
if "%~1"=="" pause
exit /b 1
