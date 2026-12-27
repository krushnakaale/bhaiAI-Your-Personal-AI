@echo off
setlocal EnableExtensions EnableDelayedExpansion

title bhaiAI Launcher
cd /d "%~dp0"
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

echo ==================================================
echo   bhaiAI - Cloud AI Personal Assistant Launcher
echo ==================================================
echo.

REM --- 1. Locate Python 3.12+ (avoid Microsoft Store stub) ---
set "PYTHON_BIN="
if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" (
    set "PYTHON_BIN=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
)
if not defined PYTHON_BIN (
    where py >nul 2>&1
    if not errorlevel 1 (
        for /f "delims=" %%P in ('py -3.12 -c "import sys; print(sys.executable)" 2^>nul') do (
            if exist "%%P" set "PYTHON_BIN=%%P"
        )
    )
)
if not defined PYTHON_BIN (
    for /f "delims=" %%P in ('where python 2^>nul') do (
        if not defined PYTHON_BIN (
            "%%P" -c "import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)" >nul 2>&1
            if not errorlevel 1 set "PYTHON_BIN=%%P"
        )
    )
)

if not defined PYTHON_BIN (
    echo [ERROR] Python 3.12+ was not found. Please install Python 3.12+ and re-run this file.
    if /I not "%~1"=="--check" pause
    exit /b 1
)
echo [OK] Python: "%PYTHON_BIN%"

REM --- 2. Locate Node.js & npm ---
where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js was not found. Please install Node.js 20+ and re-run this file.
    if /I not "%~1"=="--check" pause
    exit /b 1
)
where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm.cmd was not found on PATH. Please reinstall Node.js and re-run.
    if /I not "%~1"=="--check" pause
    exit /b 1
)
for /f "delims=" %%V in ('node -v') do echo [OK] Node.js: %%V

REM --- 3. Setup Backend Virtual Environment & Dependencies ---
echo.
echo [1/4] Checking Python backend virtual environment...
if not exist "%ROOT_DIR%\backend\.venv\Scripts\python.exe" (
    echo Creating Python virtual environment at backend\.venv ...
    "%PYTHON_BIN%" -m venv "%ROOT_DIR%\backend\.venv"
    if errorlevel 1 (
        echo [ERROR] Failed to create backend\.venv.
        if /I not "%~1"=="--check" pause
        exit /b 1
    )
)

set "VENV_PY=%ROOT_DIR%\backend\.venv\Scripts\python.exe"
echo [2/4] Verifying backend Python dependencies...
"%VENV_PY%" -c "import fastapi, uvicorn, pydantic, sqlalchemy, httpx, psutil" >nul 2>&1
if errorlevel 1 (
    echo Installing backend dependencies from backend\requirements.txt ...
    "%VENV_PY%" -m pip install --upgrade pip
    "%VENV_PY%" -m pip install -r "%ROOT_DIR%\backend\requirements.txt"
    if errorlevel 1 (
        echo [ERROR] Failed to install backend Python dependencies.
        if /I not "%~1"=="--check" pause
        exit /b 1
    )
) else (
    echo [OK] Backend dependencies ready.
)

REM --- 4. Setup Frontend Dependencies ---
echo.
echo [3/4] Checking frontend npm dependencies...
if not exist "%ROOT_DIR%\frontend\node_modules\.bin\vite.cmd" (
    echo Installing frontend dependencies in frontend\ ...
    pushd "%ROOT_DIR%\frontend"
    call npm.cmd install
    set "NPM_ERR=%errorlevel%"
    popd
    if not "%NPM_ERR%"=="0" (
        echo [ERROR] npm install failed.
        if /I not "%~1"=="--check" pause
        exit /b 1
    )
) else (
    echo [OK] Frontend dependencies ready.
)

if /I "%~1"=="--check" (
    echo.
    echo [CHECK] Pre-flight dependency checks passed cleanly.
    exit /b 0
)

REM --- 5. Start Backend & Frontend Servers ---
echo.
echo [4/4] Starting bhaiAI servers...

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
    start "bhaiAI Backend (127.0.0.1:8000)" /D "%ROOT_DIR%\backend" "%VENV_PY%" -m uvicorn app.main:create_app --factory --reload --reload-dir app --host 127.0.0.1 --port 8000
) else (
    echo [OK] Backend already running on http://127.0.0.1:8000
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5173/' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
    start "bhaiAI Frontend (127.0.0.1:5173)" /D "%ROOT_DIR%\frontend" cmd /c "npm.cmd run dev -- --host 127.0.0.1 --port 5173"
) else (
    echo [OK] Frontend already running on http://127.0.0.1:5173/
)

echo Waiting for bhaiAI UI to become ready...
powershell -NoProfile -Command "$ready = $false; for ($i = 0; $i -lt 30; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5173/' -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ready = $true; break } } catch {}; Start-Sleep -Milliseconds 700 }; if (-not $ready) { exit 1 }" >nul 2>&1

if errorlevel 1 (
    echo [WARN] Frontend took longer than expected to respond. Opening URL anyway...
)

echo Opening http://127.0.0.1:5173/ in your default browser...
start "" "http://127.0.0.1:5173/"

echo.
echo ==================================================
echo   bhaiAI is running!
echo   Frontend: http://127.0.0.1:5173/
echo   Backend:  http://127.0.0.1:8000
echo   Close the "bhaiAI Backend" and "bhaiAI Frontend"
echo   terminal windows when you want to stop the app.
echo ==================================================
timeout /t 4 >nul
endlocal
