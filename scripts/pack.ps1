<#
.SYNOPSIS
    Builds SuperBar on this PC and packs the installer, the update packages and the update feed. Uploads nothing.

.DESCRIPTION
    1. Checks the tools and that every version number agrees.
    2. Builds the UI (Vite) and the app (Cargo, release).
    3. Collects what ships in artifacts\app.
    4. vpk pack: Setup.exe, the packages and releases.win.json in artifacts\releases.
    5. Checks the result and prints the commands that publish it. You run those yourself.

.PARAMETER Version
    The version to pack. Defaults to the one in tauri.conf.json. The real app only accepts exactly that one.

.PARAMETER Notes
    Release notes as Markdown text. SuperBar shows them in the Control Center.

.PARAMETER NotesFile
    A Markdown file with the release notes.

.PARAMETER FetchPrevious
    Downloads the last published release first (reading only), so users get a small delta package.

.PARAMETER PackId
    Only for testing updates. Anything but 'SuperBar' installs next to the real app and never gets real updates.

.PARAMETER Shortcuts
    Gives a test id its shortcuts on the desktop and in the Start menu too. The real app always has them.

.PARAMETER OutputDir
    Where the packages go. Packages already in there are the base for the delta, so it is not emptied for a test id.

.PARAMETER SkipBuild
    Packs the exe from the last build. For packing a second test version quickly.

.EXAMPLE
    .\scripts\pack.ps1 -NotesFile .\release-notes.md -FetchPrevious

.EXAMPLE
    .\scripts\pack.ps1 -PackId SuperBar.DevTest -Version 0.0.1 -OutputDir .dev\feed
#>
[CmdletBinding()]
param(
    [ValidatePattern('^\d+\.\d+\.\d+(-[0-9A-Za-z][0-9A-Za-z.-]*)?$')]
    [string]$Version,
    [string]$Notes,
    [string]$NotesFile,
    [switch]$FetchPrevious,
    [ValidatePattern('^SuperBar(\.[A-Za-z0-9]+)*$')]
    [string]$PackId = 'SuperBar',
    [string]$OutputDir = 'artifacts\releases',
    [switch]$Shortcuts,
    [switch]$SkipBuild
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Installed copies find their updates through these. Never change them: id, exe name, runtime and channel (Velopack's
# default, 'win') are the same as in 0.1.
$ReleaseId = 'SuperBar'
$MainExe   = 'SuperBar.exe'
$Runtime   = 'win-x64'
$RepoUrl   = 'https://github.com/Younesidk/SuperBar'
$Icon      = 'src-tauri\icons\icon.ico'
$AppDir    = 'artifacts\app'
$IsRelease = $PackId -eq $ReleaseId

function Write-Step([string]$Text) { Write-Host "`n== $Text" -ForegroundColor Cyan }

# Only the exit code decides. Windows PowerShell turns a tool's progress on stderr into errors, hence the local
# preference.
function Invoke-Tool([string]$Exe, [string[]]$Arguments) {
    Write-Host "> $Exe $($Arguments -join ' ')" -ForegroundColor DarkGray
    $ErrorActionPreference = 'Continue'
    & $Exe @Arguments
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($code -ne 0) { throw "$Exe failed with exit code $code." }
}

Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    Write-Step '1/5  Checking tools and versions'
    if ($Notes -and $NotesFile) { throw 'Pass -Notes or -NotesFile, not both.' }
    if ($NotesFile -and -not (Test-Path $NotesFile -PathType Leaf)) { throw "Notes file not found: $NotesFile" }
    foreach ($tool in 'node', 'npm', 'cargo', 'dotnet') {
        if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool was not found." }
    }
    $configured = (Get-Content 'src-tauri\tauri.conf.json' -Raw | ConvertFrom-Json).version
    $crate = [regex]::Match((Get-Content 'src-tauri\Cargo.toml' -Raw), '(?m)^version\s*=\s*"([^"]+)"').Groups[1].Value
    if ($configured -ne $crate) { throw "tauri.conf.json says $configured, Cargo.toml says $crate. Make them equal." }
    if (-not $Version) { $Version = $configured }
    if ($IsRelease -and $Version -ne $configured) {
        throw "The app says it is $configured, so it cannot be packed as $Version. Change the version in tauri.conf.json and Cargo.toml."
    }
    Invoke-Tool 'dotnet' @('tool', 'restore')
    Write-Host "Packing $PackId $Version"

    if ($SkipBuild) {
        Write-Step '2/5  Build skipped'
    }
    else {
        Write-Step '2/5  Building the UI and the app'
        if (-not (Test-Path 'node_modules')) { Invoke-Tool 'npm.cmd' @('ci') }
        Invoke-Tool 'npm.cmd' @('run', 'build')
        # Without this the exe would contain the folders, and with them the user name, of the PC that built it.
        $cargoHome = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { Join-Path $env:USERPROFILE '.cargo' }
        $flags = "--remap-path-prefix=$cargoHome=cargo", "--remap-path-prefix=$((Get-Location).Path)=superbar"
        $env:CARGO_ENCODED_RUSTFLAGS = $flags -join [char]0x1f
        # The same for the one crate with C code that says where it is. It uses the short names of the folders.
        $short = (New-Object -ComObject Scripting.FileSystemObject).GetFolder($cargoHome).ShortPath
        if (-not $short.Contains(' ')) { $env:CFLAGS = "/d1trimfile:$short\" }
        try { Invoke-Tool 'cargo' @('build', '--release', '--locked', '--manifest-path', 'src-tauri\Cargo.toml') }
        finally { Remove-Item Env:CARGO_ENCODED_RUSTFLAGS, Env:CFLAGS -ErrorAction SilentlyContinue }
    }

    Write-Step '3/5  Collecting what ships'
    if (Test-Path $AppDir) { Remove-Item $AppDir -Recurse -Force }
    [void](New-Item "$AppDir\licences" -ItemType Directory -Force)
    Copy-Item 'src-tauri\target\release\superbar.exe' (Join-Path $AppDir $MainExe)
    Copy-Item 'ui\src\assets\fonts\*LICENSE*' "$AppDir\licences"
    Get-ChildItem $AppDir -Recurse -File | ForEach-Object { '{0,8:N1} MB  {1}' -f ($_.Length / 1MB), $_.Name } | Write-Host

    Write-Step '4/5  vpk pack'
    # Old packages in the folder are the base of the delta. A real release starts clean and fetches the published one.
    if ($IsRelease -and (Test-Path $OutputDir)) { Remove-Item $OutputDir -Recurse -Force }
    [void](New-Item $OutputDir -ItemType Directory -Force)
    if ($FetchPrevious -and $IsRelease) {
        Invoke-Tool 'dotnet' @('vpk', 'download', 'github', '--repoUrl', $RepoUrl, '--outputDir', $OutputDir)
    }
    $pack = @(
        'vpk', 'pack', '--packId', $PackId, '--packTitle', $PackId, '--packVersion', $Version,
        '--packDir', $AppDir, '--mainExe', $MainExe, '--icon', $Icon, '--runtime', $Runtime,
        # Windows 11 has WebView2. On an older Windows, Setup installs it first.
        '--framework', 'webview2',
        '--outputDir', $OutputDir)
    if ($Notes) {
        $NotesFile = "artifacts\release-notes-$Version.md"
        [IO.File]::WriteAllText((Join-Path (Get-Location) $NotesFile), $Notes, (New-Object Text.UTF8Encoding($false)))
    }
    if ($NotesFile) { $pack += @('--releaseNotes', $NotesFile) }
    if (-not $IsRelease -and -not $Shortcuts) { $pack += @('--shortcuts', 'None') }
    Invoke-Tool 'dotnet' $pack

    Write-Step '5/5  Checking the result'
    $setup = "$PackId-win-Setup.exe"
    foreach ($name in $setup, 'releases.win.json', 'RELEASES', "$PackId-$Version-full.nupkg") {
        if (-not (Test-Path (Join-Path $OutputDir $name) -PathType Leaf)) { throw "Missing: $name" }
    }
    $feed = Get-Content (Join-Path $OutputDir 'releases.win.json') -Raw | ConvertFrom-Json
    if (-not ($feed.Assets | Where-Object { $_.Version -eq $Version -and $_.Type -eq 'Full' })) {
        throw "releases.win.json does not list $Version."
    }
    Get-ChildItem $OutputDir -File | Sort-Object Name | ForEach-Object { '{0,8:N1} MB  {1}' -f ($_.Length / 1MB), $_.Name } | Write-Host
    Write-Host "`nPacked $PackId $Version in $OutputDir. Nothing was uploaded." -ForegroundColor Green

    if ($IsRelease) {
        # Packages of earlier versions stay with their own release and are not uploaded again.
        $files = Get-ChildItem $OutputDir -File | Where-Object { $_.Extension -ne '.nupkg' -or $_.Name -like "$PackId-$Version-*" } |
            ForEach-Object { "'$OutputDir\$($_.Name)'" }
        $notesArgument = if ($NotesFile) { "--notes-file '$NotesFile'" } else { '--generate-notes' }
        $kind = if ($Version.Contains('-')) { ' --prerelease' } else { '' }
        Write-Host "`nTo publish it, from a clean commit that is on GitHub:" -ForegroundColor Yellow
        Write-Host "  git tag -a v$Version -m 'SuperBar $Version'"
        Write-Host "  git push origin v$Version"
        Write-Host "  gh release create v$Version $($files -join ' ') --title 'SuperBar $Version' $notesArgument --verify-tag$kind"
    }
}
finally {
    Pop-Location
}
