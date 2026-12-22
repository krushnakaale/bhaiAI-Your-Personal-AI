$ErrorActionPreference = "Stop"

$backend = Start-Process -FilePath "e:\bhaiAI\backend\.venv\Scripts\python.exe" `
  -ArgumentList "-m", "uvicorn", "app.main:create_app", "--factory", "--host", "127.0.0.1", "--port", "8000" `
  -WorkingDirectory "e:\bhaiAI\backend" -PassThru

try {
  Set-Location "e:\bhaiAI\frontend"
  npm run dev
} finally {
  if ($backend -and -not $backend.HasExited) {
    Stop-Process -Id $backend.Id -Force
  }
}
