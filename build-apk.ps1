# PowerShell script to build Hid In Web, Android AAB/APK, and deploy to OneDrive
param(
    [ValidateSet("Debug", "Release")]
    [string]$Mode = "Debug"
)

$ErrorActionPreference = "Stop"

# Resolve physical path (Vite fails when run through a Windows junction path)
$ProjectRoot = (node -e "console.log(require('fs').realpathSync(process.argv[1]))" $PSScriptRoot).Trim()
$OneDriveApkDir = "C:\Users\andre\OneDrive\Documents\APKs"
if (-not (Test-Path $OneDriveApkDir)) {
    New-Item -ItemType Directory -Force -Path $OneDriveApkDir | Out-Null
}

$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "C:\Users\andre\AppData\Local\Android\Sdk"

Write-Host "1. Building Native Web Assets for Hid In ($ProjectRoot)..." -ForegroundColor Cyan
Set-Location (Join-Path $ProjectRoot "frontend")
$env:CAPACITOR_BUILD = "true"
npm run build
if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }

Write-Host "2. Syncing Capacitor Android & iOS Assets..." -ForegroundColor Cyan
npx cap sync android
if ($LASTEXITCODE -ne 0) { throw "npx cap sync android failed with exit code $LASTEXITCODE" }
if (Test-Path (Join-Path $ProjectRoot "frontend\ios")) {
    npx cap sync ios
}
node scripts/harden-cap-config-xml.mjs

Set-Location (Join-Path $ProjectRoot "frontend\android")
if ($Mode -eq "Release") {
    Write-Host "3. Compiling Signed Release AAB & APK with Gradle (R8 minified)..." -ForegroundColor Cyan
    cmd.exe /c "gradlew.bat bundleRelease assembleRelease --no-daemon"
    if ($LASTEXITCODE -ne 0) { throw "Release Gradle build failed with exit code $LASTEXITCODE" }

    $AabPath = Join-Path $ProjectRoot "frontend\android\app\build\outputs\bundle\release\app-release.aab"
    if (Test-Path $AabPath) {
        Copy-Item $AabPath (Join-Path $OneDriveApkDir "HidIn-KJV.aab") -Force
        Write-Host "Deployed Google Play AAB to OneDrive: $OneDriveApkDir\HidIn-KJV.aab" -ForegroundColor Green
    }

    $SourceApk = Join-Path $ProjectRoot "frontend\android\app\build\outputs\apk\release\app-release.apk"
    if (-not (Test-Path $SourceApk)) {
        $SourceApk = Join-Path $ProjectRoot "frontend\android\app\build\outputs\apk\release\app-release-unsigned.apk"
    }
} else {
    Write-Host "3. Compiling Debug APK with Gradle..." -ForegroundColor Cyan
    cmd.exe /c "gradlew.bat assembleDebug --no-daemon"
    if ($LASTEXITCODE -ne 0) { throw "gradlew.bat assembleDebug failed with exit code $LASTEXITCODE" }
    $SourceApk = Join-Path $ProjectRoot "frontend\android\app\build\outputs\apk\debug\app-debug.apk"
}

$DestApk = Join-Path $OneDriveApkDir "HidIn-KJV.apk"
Write-Host "4. Deploying HidIn-KJV.apk to OneDrive..." -ForegroundColor Cyan
Copy-Item $SourceApk $DestApk -Force

Write-Host "`nSuccessfully deployed Hid In ($Mode) to OneDrive APKs folder:" -ForegroundColor Green
Get-Item $DestApk | Select-Object Name, Length, LastWriteTime | Format-Table
