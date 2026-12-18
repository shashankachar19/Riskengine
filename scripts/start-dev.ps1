param(
    [ValidateSet("", "mock", "ollama", "gemini", "cloud")]
    [string]$LlmProvider = "",
    [int]$BackendPort = 8000,
    [int]$FrontendPort = 5173
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RepoRoot

$venvPython = Join-Path $RepoRoot "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $venvPython)) {
    Write-Error "backend\.venv was not found. Create/activate the Python virtual environment first."
    exit 1
}

Write-Host "=== RiskEngine Unified Local Dev Launcher (:$BackendPort <-> :$FrontendPort) ===" -ForegroundColor Cyan
$env:PYTHONPATH = "."
if ($LlmProvider) {
    $env:LLM_PROVIDER = $LlmProvider
}
$env:VITE_API_BASE_URL = "http://localhost:$BackendPort"
$env:VITE_WS_BASE_URL = "ws://localhost:$BackendPort"
$env:VITE_PROXY_TARGET = "http://127.0.0.1:$BackendPort"

Write-Host "`n[1/3] Running Alembic database migrations..." -ForegroundColor Cyan
& $venvPython -m alembic -c "backend\alembic.ini" upgrade head
if ($LASTEXITCODE -ne 0) {
    Write-Error "Alembic migration failed."
    exit $LASTEXITCODE
}

$uvicornProc = $null
try {
    Write-Host "`n[2/3] Starting FastAPI backend on http://127.0.0.1:$BackendPort ..." -ForegroundColor Cyan
    $uvicornProc = Start-Process -FilePath $venvPython `
        -ArgumentList "-m", "uvicorn", "backend.app.main:app", "--host", "127.0.0.1", "--port", "$BackendPort", "--reload" `
        -WorkingDirectory $RepoRoot `
        -PassThru `
        -NoNewWindow

    $healthy = $false
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 300
        try {
            $resp = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$BackendPort/api/health" -TimeoutSec 2
            if ($resp.StatusCode -eq 200) {
                $healthy = $true
                break
            }
        } catch {
            # Waiting for uvicorn startup
        }
    }
    if (-not $healthy) {
        throw "FastAPI backend did not respond on http://127.0.0.1:$BackendPort/api/health"
    }

    Write-Host "`n[3/3] FastAPI :$BackendPort READY -> launching Vite dev server on http://localhost:$FrontendPort ..." -ForegroundColor Green
    & npm run dev -- --port $FrontendPort
}
finally {
    if ($uvicornProc -and -not $uvicornProc.HasExited) {
        Write-Host "`nStopping FastAPI backend (PID $($uvicornProc.Id))..." -ForegroundColor Yellow
        Stop-Process -Id $uvicornProc.Id -Force -ErrorAction SilentlyContinue
    }
}
