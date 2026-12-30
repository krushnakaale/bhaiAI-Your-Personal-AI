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

if /I "%~1"=="--stop" (
    echo Stopping bhaiAI background servers...
    powershell -NoProfile -Command "$stopped = @(); $ports = Get-NetTCPConnection -LocalPort 8000,5173 -State Listen -ErrorAction SilentlyContinue; $allProcs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue; if ($ports) { foreach ($procId in ($ports.OwningProcess | Sort-Object -Unique)) { $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue; $cim = $allProcs | Where-Object { $_.ProcessId -eq $procId } | Select-Object -First 1; $parentId = if ($cim) { $cim.ParentProcessId } else { $null }; $parent = if ($parentId) { Get-Process -Id $parentId -ErrorAction SilentlyContinue } else { $null }; $children = $allProcs | Where-Object { $_.ParentProcessId -eq $procId -or ($_.CommandLine -match ('parent_pid=' + $procId + '\b')) }; foreach ($ch in $children) { & taskkill /PID $ch.ProcessId /T /F 2>$null | Out-Null; $stopped += ('PID ' + $ch.ProcessId + ' (' + $ch.Name + ')') }; $isBhaiAi = ($proc -and $proc.Path -like '*bhaiAI*') -or ($cim -and $cim.CommandLine -match 'bhaiAI|app\.main:create_app|vite\.js'); if ($isBhaiAi -and $proc) { $targetPid = if ($parent -and $parent.ProcessName -eq $proc.ProcessName) { $parent.Id } else { $procId }; & taskkill /PID $targetPid /T /F 2>$null | Out-Null; $stopped += ('PID ' + $targetPid + ' (' + $proc.ProcessName + ')') } } }; foreach ($sp in ($allProcs | Where-Object { $_.CommandLine -match 'app\.main:create_app.*8000|node_modules\\vite\\bin\\vite\.js.*5173' })) { & taskkill /PID $sp.ProcessId /T /F 2>$null | Out-Null; $stopped += ('PID ' + $sp.ProcessId + ' (' + $sp.Name + ')') }; Start-Sleep -Milliseconds 700; if ($stopped.Count -gt 0) { $stopped | Sort-Object -Unique | ForEach-Object { Write-Output ('Stopped ' + $_) } } else { Write-Output 'No bhaiAI servers listening on ports 8000 or 5173.' }"
    exit /b 0
)

REM --- 5. Start Backend & Frontend Servers Silently (No External Windows) ---
echo.
echo [4/4] Starting bhaiAI servers silently in background...

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
    powershell -NoProfile -WindowStyle Hidden -Command "$logDir = Join-Path '%ROOT_DIR%' '.data\logs'; New-Item -ItemType Directory -Force -Path $logDir | Out-Null; Start-Process -FilePath '%VENV_PY%' -ArgumentList '-m','uvicorn','app.main:create_app','--factory','--host','127.0.0.1','--port','8000' -WorkingDirectory (Join-Path '%ROOT_DIR%' 'backend') -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logDir 'backend.out.log') -RedirectStandardError (Join-Path $logDir 'backend.err.log')"
) else (
    echo [OK] Backend already running on http://127.0.0.1:8000
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5173/' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
    powershell -NoProfile -WindowStyle Hidden -Command "$logDir = Join-Path '%ROOT_DIR%' '.data\logs'; New-Item -ItemType Directory -Force -Path $logDir | Out-Null; $nodeBin = (Get-Command node).Source; Start-Process -FilePath $nodeBin -ArgumentList 'node_modules\vite\bin\vite.js','--host','127.0.0.1','--port','5173' -WorkingDirectory (Join-Path '%ROOT_DIR%' 'frontend') -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logDir 'frontend.out.log') -RedirectStandardError (Join-Path $logDir 'frontend.err.log')"
) else (
    echo [OK] Frontend already running on http://127.0.0.1:5173/
)

echo Waiting for bhaiAI UI to become ready...
powershell -NoProfile -Command "$ready = $false; for ($i = 0; $i -lt 30; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5173/' -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ready = $true; break } } catch {}; Start-Sleep -Milliseconds 700 }; if (-not $ready) { exit 1 }" >nul 2>&1

if errorlevel 1 (
    echo [WARN] Frontend took longer than expected to respond. Check .data\logs\frontend.err.log. Opening URL anyway...
)

echo Opening http://127.0.0.1:5173/ in your default browser...
start "" "http://127.0.0.1:5173/"

echo.
echo ==================================================
echo   bhaiAI is running cleanly in the background!
echo   UI URL:   http://127.0.0.1:5173/
echo   Stop App: Run Stop-bhaiAI.bat (or Start-bhaiAI.bat --stop)
echo ==================================================
endlocal
exit /b 0
