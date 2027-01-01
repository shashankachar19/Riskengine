# Local rehearsal only. Serve the SPA and both API versions on one loopback port.
[CmdletBinding()]
param(
    [ValidateSet("gemini", "ollama", "cloud", "mock")]
    [string]$Provider = "gemini",
    [ValidateRange(1024, 65535)]
    [int]$Port = 8012,
    [string]$OllamaModel = "llama3.1:8b",
    [string]$DrillFile,
    [switch]$Twin,
    [switch]$SkipBuild
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $python)) { throw "Install the backend environment first. See docs/logistics-demo.md" }
# Restore the calling shell's settings even if a command fails.
$settings = @{
    ENABLE_DEMO_AUTH = "true"
    DATABASE_URL = "sqlite:///./backend/warehouse_agents.db"
    LLM_PROVIDER = $Provider
    VITE_API_BASE_URL = "http://127.0.0.1:$Port"
    VITE_WS_BASE_URL = "ws://127.0.0.1:$Port"
    VITE_WAREHOUSE_API_URL = "http://127.0.0.1:$Port"
}
if ($Twin) { $settings.WAREHOUSE_TWIN_ENABLED = "true" }
if ($DrillFile) {
    $settings.WAREHOUSE_DRILL_FILE = (Resolve-Path -LiteralPath $DrillFile).Path
}
if ($Provider -eq "ollama") { $settings.OLLAMA_MODEL = $OllamaModel }
$previous = @{}
Push-Location -LiteralPath $root
try {
    foreach ($name in $settings.Keys) {
        $previous[$name] = [Environment]::GetEnvironmentVariable($name)
        [Environment]::SetEnvironmentVariable($name, $settings[$name])
    }
    if (-not $SkipBuild) {
        npm.cmd run build
        if ($LASTEXITCODE) { throw "Frontend build failed" }
    }
    if (-not (Test-Path -LiteralPath "dist\index.html")) { throw "Missing frontend. Run without -SkipBuild." }
    & $python -m alembic -c backend/alembic.ini upgrade head
    if ($LASTEXITCODE) { throw "Local database migration failed" }
    Write-Host "RiskEngine V2 | http://127.0.0.1:$Port/ | requested provider $Provider"
    & $python -m uvicorn backend.app.main:app --host 127.0.0.1 --port $Port
    if ($LASTEXITCODE) { throw "Local server exited with an error" }
}
finally {
    foreach ($name in $previous.Keys) { [Environment]::SetEnvironmentVariable($name, $previous[$name]) }
    Pop-Location
}
