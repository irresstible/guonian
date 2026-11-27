# Cloudflare deploy script (D1-only, no R2).
# Run:
#   Set-Location d:\projects\vue\NewYears\server
#   powershell -ExecutionPolicy Bypass -File .\deploy.ps1

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $scriptDir

# Load CLOUDFLARE_API_TOKEN from registry (HKCU\Environment) in case the
# current shell didn't pick up the user-level env var change.
$regToken = (Get-ItemProperty "HKCU:\Environment" -Name "CLOUDFLARE_API_TOKEN" -ErrorAction SilentlyContinue).CLOUDFLARE_API_TOKEN
if ($regToken -and -not $env:CLOUDFLARE_API_TOKEN) {
    $env:CLOUDFLARE_API_TOKEN = $regToken
    Write-Host "Loaded CLOUDFLARE_API_TOKEN from registry (len=$($regToken.Length))" -ForegroundColor Gray
}

function Step($msg) { Write-Host ""; Write-Host "==== $msg ====" -ForegroundColor Cyan }

$wranglerJson = Join-Path $scriptDir "wrangler.jsonc"

# ---- 0. Verify ----
Step "0. Verify auth via D1 list"
$probe = npx wrangler d1 list 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) {
    Write-Error "API call failed. Output: $probe"
    exit 1
}
Write-Host "Auth OK." -ForegroundColor Green

# ---- 1. D1 database_id ----
Step "1. D1 database_id (from wrangler.jsonc)"
$content = Get-Content $wranglerJson -Raw -Encoding UTF8
$dbId = $null
if ($content -match '"database_id"\s*:\s*"([0-9a-f-]{36})"') { $dbId = $Matches[1] }
if (-not $dbId -or $dbId -eq "00000000-0000-0000-0000-000000000000") {
    Write-Host "Creating D1..."
    $createOut = npx wrangler d1 create newyears-db 2>&1 | Out-String
    Write-Host $createOut
    if ($createOut -match 'database_id["''\s:=]+([0-9a-f-]{36})') { $dbId = $Matches[1] }
    if (-not $dbId) { Write-Error "Cannot parse D1 database_id."; exit 1 }
    $content = [regex]::Replace($content, '"database_id"\s*:\s*"[^"]+"', ('"database_id": "' + $dbId + '"'))
    Set-Content $wranglerJson -Value $content -Encoding UTF8 -NoNewline
    Write-Host "database_id written." -ForegroundColor Green
} else {
    Write-Host "database_id already in wrangler.jsonc: $dbId" -ForegroundColor Green
}

# ---- 2. Secrets ----
Step "2. Inject production secrets"
$secretBytes = New-Object byte[] 32
$rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
$rng.GetBytes($secretBytes)
$rng.Dispose()
$secret = -join ($secretBytes | ForEach-Object { $_.ToString('x2') })
Write-Host "JWT_SECRET length: $($secret.Length)" -ForegroundColor Green
$secret | npx wrangler secret put JWT_SECRET

# ---- 3. Migrations ----
Step "3. Apply D1 migrations (remote)"
npx wrangler d1 migrations apply DB --remote

# ---- 4. Build frontend ----
Step "4. Build frontend"
Set-Location (Split-Path -Parent $scriptDir)
pnpm build-only
if ($LASTEXITCODE -ne 0) { Write-Error "Frontend build failed"; exit 1 }

# ---- 5. Deploy ----
Step "5. Deploy Workers + frontend assets"
Set-Location $scriptDir
npx wrangler deploy

Step "6. Done"
Write-Host "Look above for the *.workers.dev URL. Visit /api/v1/health to verify." -ForegroundColor Green
