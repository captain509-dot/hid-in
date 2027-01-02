# PowerShell script to build Hid In Web, Android AAB/APK, and deploy to OneDrive
param(
    [ValidateSet("Debug", "Release")]
    [string]$Mode = "Release"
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

if ($Mode -eq "Release") {
    # R3-04: Validate production API base URL if overridden
    if ($env:VITE_API_BASE_URL) {
        $ApiUrl = $env:VITE_API_BASE_URL.Trim()
        if (-not $ApiUrl.StartsWith("https://", [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "Release build blocked: VITE_API_BASE_URL ('$ApiUrl') must start with https://"
        }
        if ($ApiUrl -match "(?i)(localhost|127\.0\.0\.1)") {
            throw "Release build blocked: VITE_API_BASE_URL ('$ApiUrl') must not point to localhost or 127.0.0.1"
        }
    }

    # R3-04: Verify release signing credentials upfront (env vars or keystore.properties)
    $KeystorePropsPath = Join-Path $ProjectRoot "frontend\android\keystore.properties"
    $StorePath = $env:ANDROID_KEYSTORE_PATH
    $StorePass = $env:ANDROID_KEYSTORE_PASSWORD
    $KeyAlias = $env:ANDROID_KEY_ALIAS
    $KeyPass = $env:ANDROID_KEY_PASSWORD

    if (Test-Path $KeystorePropsPath) {
        $Props = @{}
        Get-Content $KeystorePropsPath | ForEach-Object {
            $Line = $_.Trim()
            if ($Line -and -not $Line.StartsWith("#") -and $Line.Contains("=")) {
                $Idx = $Line.IndexOf("=")
                $K = $Line.Substring(0, $Idx).Trim()
                $V = $Line.Substring($Idx + 1).Trim()
                $Props[$K] = $V
            }
        }
        if (-not $StorePath) { $StorePath = $Props["storeFile"] }
        if (-not $StorePass) { $StorePass = $Props["storePassword"] }
        if (-not $KeyAlias) { $KeyAlias = $Props["keyAlias"] }
        if (-not $KeyPass) { $KeyPass = $Props["keyPassword"] }
    }

    $ResolvedStorePath = $StorePath
    if ($ResolvedStorePath -and -not [System.IO.Path]::IsPathRooted($ResolvedStorePath)) {
        $AppRelative = Join-Path $ProjectRoot ("frontend\android\app\" + $ResolvedStorePath)
        $AndroidRelative = Join-Path $ProjectRoot ("frontend\android\" + $ResolvedStorePath)
        if (Test-Path $AppRelative) {
            $ResolvedStorePath = $AppRelative
        } elseif (Test-Path $AndroidRelative) {
            $ResolvedStorePath = $AndroidRelative
        }
    }

    if (-not ($ResolvedStorePath -and $StorePass -and $KeyAlias -and $KeyPass -and (Test-Path $ResolvedStorePath))) {
        throw "Release signing credentials are required for Release builds. Set ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD (pointing to an existing keystore) or configure frontend\android\keystore.properties."
    }
}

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
    if (-not (Test-Path $AabPath)) {
        throw "Expected signed release AAB not found at $AabPath"
    }

    $SourceApk = Join-Path $ProjectRoot "frontend\android\app\build\outputs\apk\release\app-release.apk"
    if (-not (Test-Path $SourceApk)) {
        throw "Expected signed release APK not found at $SourceApk (unsigned release builds are forbidden)"
    }

    # R3-04: Cryptographically verify signed APK with apksigner
    $BuildToolsDir = Join-Path $env:ANDROID_HOME "build-tools"
    $ApkSigner = Get-ChildItem -Path $BuildToolsDir -Filter "apksigner.bat" -Recurse -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending |
        Select-Object -First 1 -ExpandProperty FullName
    if (-not $ApkSigner) {
        throw "apksigner.bat not found under $BuildToolsDir. Install Android SDK Build-Tools to verify Release APKs."
    }

    Write-Host "4. Verifying Release APK signature with apksigner..." -ForegroundColor Cyan
    & $ApkSigner verify --verbose $SourceApk
    if ($LASTEXITCODE -ne 0) { throw "apksigner verification failed with exit code $LASTEXITCODE" }

    $DestAab = Join-Path $OneDriveApkDir "HidIn-KJV.aab"
    Copy-Item $AabPath $DestAab -Force
    Write-Host "Deployed signed Google Play AAB to OneDrive: $DestAab" -ForegroundColor Green
} else {
    Write-Host "3. Compiling Debug APK with Gradle..." -ForegroundColor Cyan
    cmd.exe /c "gradlew.bat assembleDebug --no-daemon"
    if ($LASTEXITCODE -ne 0) { throw "gradlew.bat assembleDebug failed with exit code $LASTEXITCODE" }
    $SourceApk = Join-Path $ProjectRoot "frontend\android\app\build\outputs\apk\debug\app-debug.apk"
    if (-not (Test-Path $SourceApk)) {
        throw "Expected Debug APK not found at $SourceApk"
    }
}

$DestApk = Join-Path $OneDriveApkDir "HidIn-KJV.apk"
Write-Host "5. Deploying HidIn-KJV.apk to OneDrive..." -ForegroundColor Cyan
Copy-Item $SourceApk $DestApk -Force

Write-Host "`nSuccessfully deployed Hid In ($Mode) to OneDrive APKs folder:" -ForegroundColor Green
Get-Item $DestApk | Select-Object Name, Length, LastWriteTime | Format-Table
if ($Mode -eq "Release" -and (Test-Path (Join-Path $OneDriveApkDir "HidIn-KJV.aab"))) {
    Get-Item (Join-Path $OneDriveApkDir "HidIn-KJV.aab") | Select-Object Name, Length, LastWriteTime | Format-Table
}
