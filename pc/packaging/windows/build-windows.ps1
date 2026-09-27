# Oorty PC - Windows Executable Packaging Script (PowerShell)
$ErrorActionPreference = "Stop"

Write-Host "===================================================" -ForegroundColor Cyan
Write-Host "  Building Oorty PC Windows Executable (NSIS .exe) " -ForegroundColor Cyan
Write-Host "===================================================" -ForegroundColor Cyan

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Resolve-Path "$ScriptDir\..\.."
Set-Location $RepoRoot
$env:ZCODE_ENV = "production"

Write-Host "-> [1/2] Building desktop frontend and host assets..." -ForegroundColor Yellow
pnpm --filter @zcode/desktop build:no-runtime-assets

Write-Host "-> [2/2] Generating Windows NSIS Installer..." -ForegroundColor Yellow
pnpm --filter @zcode/desktop exec electron-builder --config electron-builder.config.js --win nsis --x64

Write-Host "=== Packaging Complete! ===" -ForegroundColor Green
Get-ChildItem -Path "packages/desktop/dist" -Filter "*.exe" | Format-Table Name, Length, LastWriteTime
