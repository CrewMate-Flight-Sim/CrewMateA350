# Fetches the CrewMate-INI-Relay add-on pinned in relay.version and unpacks it into src-tauri/Relay, bundled with the app.
# Set CREWMATE_RELAY_DIST to a CrewMate-INI-Relay dist/ folder to test an unreleased build instead.
# Runs from beforeDevCommand and beforeBuildCommand, so it must stay Windows PowerShell 5.1 compatible.

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$repoUrl = "https://github.com/CrewMate-Flight-Sim/CrewMate-INI-Relay"

$version = (Get-Content (Join-Path $root "relay.version") -Raw).Trim()
if ($version -notmatch '^\d+\.\d+\.\d+$') {
    throw "[Relay] relay.version must be X.Y.Z, found '$version'"
}
$zipName = "crewmate-fms-relay-$version.zip"

# Get-FileHash goes missing when Windows PowerShell inherits PowerShell 7's module path
function Get-Sha256([string]$path) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $stream = [System.IO.File]::OpenRead($path)
    try {
        return ([System.BitConverter]::ToString($sha.ComputeHash($stream)) -replace '-', '').ToLowerInvariant()
    } finally {
        $stream.Dispose()
        $sha.Dispose()
    }
}

function Assert-Verified([string]$dir) {
    $line = Get-Content (Join-Path $dir "SHA256SUMS") | Where-Object { $_ -match "^[0-9a-fA-F]{64}\s+\*?$([regex]::Escape($zipName))$" }
    if (-not $line) { throw "[Relay] SHA256SUMS in $dir has no entry for $zipName" }
    if ((Get-Sha256 (Join-Path $dir $zipName)) -ne $line.Substring(0, 64).ToLowerInvariant()) {
        throw "[Relay] SHA256 mismatch for $zipName. Delete $dir and run again."
    }
}

if ($env:CREWMATE_RELAY_DIST) {
    $source = $env:CREWMATE_RELAY_DIST
    Write-Warning "[Relay] CREWMATE_RELAY_DIST is set: using the local build in $source, not the v$version release"
} else {
    $source = Join-Path $root ".relay-cache\v$version"
    if (-not (Test-Path $source)) {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        # Moved into the cache only once verified, so a failed run leaves nothing half-done
        $partial = "$source.partial"
        if (Test-Path $partial) { Remove-Item $partial -Recurse -Force }
        New-Item -ItemType Directory -Force -Path $partial | Out-Null
        foreach ($name in @("SHA256SUMS", $zipName)) {
            $url = "$repoUrl/releases/download/v$version/$name"
            Write-Host "[Relay] Downloading $url"
            try {
                Invoke-WebRequest -Uri $url -OutFile (Join-Path $partial $name) -UseBasicParsing
            } catch {
                Remove-Item $partial -Recurse -Force
                throw "[Relay] Could not download $url. Check that relay.version names an existing CrewMate-INI-Relay release. ($($_.Exception.Message))"
            }
        }
        Assert-Verified $partial
        Move-Item $partial $source
    }
}
Assert-Verified $source

$target = Join-Path $root "src-tauri\Relay"
if (Test-Path $target) { Remove-Item $target -Recurse -Force }
# Expand-Archive has the same module path problem as Get-FileHash
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $source $zipName), $target)
Write-Host "[Relay] Add-on $(if ($env:CREWMATE_RELAY_DIST) { 'local build' } else { "v$version" }) ready"
