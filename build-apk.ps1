# PowerShell script to build frontend, sync Android, and deploy Hid In APK to OneDrive
$ErrorActionPreference = "Stop"

# Resolve physical path (Vite fails when run through a Windows junction path)
$ProjectRoot = (node -e "console.log(require('fs').realpathSync(process.argv[1]))" $PSScriptRoot).Trim()
$OneDriveApkDir = "C:\Users\andre\OneDrive\Documents\APKs"
if (-not (Test-Path $OneDriveApkDir)) {
    New-Item -ItemType Directory -Force -Path $OneDriveApkDir | Out-Null
}

$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "C:\Users\andre\AppData\Local\Android\Sdk"

Write-Host "1. Building Web Assets for Hid In ($ProjectRoot)..." -ForegroundColor Cyan
Set-Location (Join-Path $ProjectRoot "frontend")
npm run build
if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }

Write-Host "2. Syncing Capacitor Android Assets..." -ForegroundColor Cyan
npx cap sync android
if ($LASTEXITCODE -ne 0) { throw "npx cap sync android failed with exit code $LASTEXITCODE" }

Write-Host "3. Compiling Android APK with Gradle..." -ForegroundColor Cyan
Set-Location (Join-Path $ProjectRoot "frontend\android")
cmd.exe /c "gradlew.bat assembleDebug"
if ($LASTEXITCODE -ne 0) { throw "gradlew.bat assembleDebug failed with exit code $LASTEXITCODE" }

$SourceApk = Join-Path $ProjectRoot "frontend\android\app\build\outputs\apk\debug\app-debug.apk"
$DestApk = Join-Path $OneDriveApkDir "HidIn-KJV.apk"

Write-Host "4. Deploying HidIn-KJV.apk to OneDrive..." -ForegroundColor Cyan
Copy-Item $SourceApk $DestApk -Force

Write-Host "`nSuccessfully deployed Hid In to OneDrive APKs folder:" -ForegroundColor Green
Get-Item $DestApk | Select-Object Name, Length, LastWriteTime | Format-Table
