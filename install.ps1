# Installs Node.js and Git for start.bat, whichever is asked for: install.ps1 node git
# Only what their makers offer and have signed is run. One request for permission for both.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue" # the bar makes downloads many times slower
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$wanted = @($args | Where-Object { $_ -in "node", "git" })

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
    try {
        $run = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" $($wanted -join ' ')"
        exit $run.ExitCode
    } catch {
        Write-Host "  Not installed: no permission."
        exit 1
    }
}

$arm = "ARM64" -in $env:PROCESSOR_ARCHITECTURE, $env:PROCESSOR_ARCHITEW6432
$dir = Join-Path $env:TEMP ("backup-dashboard-" + [guid]::NewGuid())
New-Item -ItemType Directory $dir | Out-Null

function Get-Signed($url, $maker) {
    $file = Join-Path $dir ($url -split "/")[-1]
    Write-Host "  Downloading $url"
    Invoke-WebRequest $url -OutFile $file -UseBasicParsing
    $signed = Get-AuthenticodeSignature $file
    if ($signed.Status -ne "Valid" -or $signed.SignerCertificate.Subject -notmatch $maker) { throw "The signature of $file is not right." }
    $file
}
function Install($program, $arguments) {
    Write-Host "  Installing"
    $run = Start-Process $program -ArgumentList $arguments -Wait -PassThru
    if ($run.ExitCode -notin 0, 1641, 3010) { throw "The installer ended with $($run.ExitCode)." }
}

$failed = 0
foreach ($one in $wanted) {
    try {
        if ($one -eq "node") {
            $all = Invoke-RestMethod "https://nodejs.org/dist/index.json" -UseBasicParsing
            $version = ($all | Where-Object { $_.lts -and [int]($_.version -replace "^v(\d+)\..*", '$1') -ge 24 } | Select-Object -First 1).version
            $file = Get-Signed "https://nodejs.org/dist/$version/node-$version-$(if ($arm) { 'arm64' } else { 'x64' }).msi" "OpenJS Foundation|Node\.js Foundation"
            Install "msiexec.exe" "/i `"$file`" /passive /norestart"
        } else {
            $latest = Invoke-RestMethod "https://api.github.com/repos/git-for-windows/git/releases/latest" -UseBasicParsing
            $end = if ($arm) { "-arm64.exe" } else { "-64-bit.exe" }
            $url = ($latest.assets | Where-Object { $_.name -like "Git-*$end" } | Select-Object -First 1).browser_download_url
            $file = Get-Signed $url "Johannes Schindelin"
            Install $file "/VERYSILENT /NORESTART /SP- /SUPPRESSMSGBOXES"
        }
        Write-Host "  Done: $one"
    } catch {
        $failed = 1
        Write-Host "  Not installed: $one. $($_.Exception.Message)"
        Start-Sleep 6 # the window closes after this
    }
}
Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
exit $failed
