param(
    [ValidateSet("mock", "ollama", "cloud")]
    [string]$LlmProvider = "mock",
    [int]$Port = 8000,
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RepoRoot

Write-Host "=== RiskEngine Single-Link Ngrok Launcher ===" -ForegroundColor Cyan
Write-Host "Workspace : $RepoRoot"
Write-Host "LLM Mode  : $LlmProvider"
Write-Host "Local Port: $Port"

$ngrokCmd = Get-Command ngrok -ErrorAction SilentlyContinue
if (-not $ngrokCmd) {
    Write-Error "ngrok CLI was not found in PATH. Install ngrok (winget install Ngrok.Ngrok) and retry."
    exit 1
}

& ngrok config check *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "[ACTION REQUIRED] ngrok authtoken is not configured yet." -ForegroundColor Yellow
    Write-Host "  1. Sign in at https://dashboard.ngrok.com/get-started/your-authtoken and copy your free token."
    Write-Host "  2. Run once in PowerShell:"
    Write-Host "     ngrok config add-authtoken <YOUR_NGROK_TOKEN>" -ForegroundColor Green
    Write-Host "  3. Re-run: .\scripts\start_ngrok_demo.ps1" -ForegroundColor Green
    exit 1
}

if (-not $SkipBuild) {
    Write-Host "`n[1/4] Building production frontend bundle (dist/)..." -ForegroundColor Cyan
    & npm run build
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Frontend build failed."
        exit $LASTEXITCODE
    }
}

$venvPython = Join-Path $RepoRoot "backend\.venv\Scripts\python.exe"
$venvAlembic = Join-Path $RepoRoot "backend\.venv\Scripts\alembic.exe"
if (-not (Test-Path $venvPython) -or -not (Test-Path $venvAlembic)) {
    Write-Error "backend\.venv was not found. Create/activate the Python virtual environment first."
    exit 1
}

Write-Host "`n[2/4] Preparing SQLite demo persistence (backend/riskengine_demo.db)..." -ForegroundColor Cyan
$env:PYTHONPATH = "."
$env:DATABASE_URL = "sqlite:///./backend/riskengine_demo.db"
$env:LLM_PROVIDER = $LlmProvider
& $venvAlembic -c "backend\alembic.ini" upgrade head
if ($LASTEXITCODE -ne 0) {
    Write-Error "Alembic migration failed."
    exit $LASTEXITCODE
}

$uvicornProc = $null
$ngrokProc = $null

try {
    Write-Host "`n[3/4] Starting FastAPI + SPA server on http://127.0.0.1:$Port ..." -ForegroundColor Cyan
    $uvicornProc = Start-Process -FilePath $venvPython `
        -ArgumentList "-m", "uvicorn", "backend.app.main:app", "--host", "127.0.0.1", "--port", "$Port" `
        -WorkingDirectory $RepoRoot `
        -PassThru `
        -NoNewWindow

    $healthy = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 300
        try {
            $resp = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
            if ($resp.StatusCode -eq 200) {
                $healthy = $true
                break
            }
        } catch {
            # Still booting
        }
    }
    if (-not $healthy) {
        throw "Backend failed to become healthy on http://127.0.0.1:$Port/api/health"
    }

    Write-Host "`n[4/4] Opening ngrok public HTTPS/WSS tunnel -> http://127.0.0.1:$Port ..." -ForegroundColor Cyan
    $ngrokProc = Start-Process -FilePath $ngrokCmd.Source `
        -ArgumentList "http", "$Port", "--log=stdout" `
        -WorkingDirectory $RepoRoot `
        -PassThru `
        -NoNewWindow

    $publicUrl = $null
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 350
        try {
            $tunnels = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 2
            $httpsTunnel = $tunnels.tunnels | Where-Object { $_.public_url -like "https://*" } | Select-Object -First 1
            if ($httpsTunnel) {
                $publicUrl = $httpsTunnel.public_url
                break
            }
        } catch {
            # Tunnel API not ready yet
        }
    }

    Write-Host ""
    if ($publicUrl) {
        Write-Host "================================================================" -ForegroundColor Green
        Write-Host " SHARE THIS NGROK LINK WITH YOUR PEERS:" -ForegroundColor Green
        Write-Host "   $publicUrl" -ForegroundColor White
        Write-Host " Local inspection dashboard: http://127.0.0.1:4040" -ForegroundColor Gray
        Write-Host " Local app URL            : http://localhost:$Port" -ForegroundColor Gray
        Write-Host "================================================================" -ForegroundColor Green
    } else {
        Write-Warning "ngrok started, inspect live public URL at http://127.0.0.1:4040"
    }

    Write-Host "`nKeep this window open while your peers test RiskEngine. Press Ctrl+C to stop both servers." -ForegroundColor Yellow
    Wait-Process -Id $ngrokProc.Id
}
finally {
    Write-Host "`nStopping ngrok and FastAPI demo servers..." -ForegroundColor Cyan
    if ($ngrokProc -and -not $ngrokProc.HasExited) {
        Stop-Process -Id $ngrokProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($uvicornProc -and -not $uvicornProc.HasExited) {
        Stop-Process -Id $uvicornProc.Id -Force -ErrorAction SilentlyContinue
    }
}
