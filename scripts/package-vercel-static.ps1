$ErrorActionPreference = "Stop"

$projectRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$workspaceRoot = Split-Path $projectRoot -Parent
$zipPath = Join-Path $workspaceRoot "008-20260504-vercel-static-direct.zip"
$tempPath = Join-Path $workspaceRoot (".package-temp-vercel-static-" + [System.Guid]::NewGuid().ToString())

$exclude = @(
  ".git",
  "node_modules",
  ".codex-run",
  ".env.local",
  "dist",
  "api"
)

New-Item -ItemType Directory -Path $tempPath | Out-Null

Get-ChildItem -LiteralPath $projectRoot -Force |
  Where-Object { $exclude -notcontains $_.Name } |
  ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $tempPath -Recurse -Force
  }

if (Test-Path -LiteralPath $zipPath) {
  Remove-Item -LiteralPath $zipPath -Force
}

Compress-Archive -Path (Join-Path $tempPath "*") -DestinationPath $zipPath -Force
Remove-Item -LiteralPath $tempPath -Recurse -Force

Write-Host "Created package:"
Write-Host $zipPath
