@echo off
REM Oorty PC - Windows Executable Packaging Script (NSIS Installer)
echo ===================================================
echo   Building Oorty PC Windows Executable (NSIS .exe)
echo ===================================================

cd /d "%~dp0..\.."
set ZCODE_ENV=production

echo [1/3] Verifying and building desktop bundle...
call pnpm --filter @zcode/desktop build:no-runtime-assets
if %errorlevel% neq 0 (
    echo Error during desktop build!
    exit /b %errorlevel%
)

echo [2/3] Building Windows NSIS installer via electron-builder...
call pnpm --filter @zcode/desktop exec electron-builder --config electron-builder.config.js --win nsis --x64
if %errorlevel% neq 0 (
    echo Error during electron-builder packaging!
    exit /b %errorlevel%
)

echo [3/3] Packaging completed successfully!
echo Installer artifact is located in packages\desktop\dist\
dir packages\desktop\dist\*.exe
pause
