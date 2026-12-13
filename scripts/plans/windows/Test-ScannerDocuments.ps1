param(
    [string] $ScratchRoot = [IO.Path]::GetTempPath(),
    [switch] $KeepArtifacts
)

$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'Scanner-Documents.ps1'
$tokens = $null
$parseErrors = $null
$null = [Management.Automation.Language.Parser]::ParseFile($script, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw "PowerShell parse failed: $($parseErrors[0].Message)" }

$scratch = [IO.Path]::GetFullPath($ScratchRoot)
New-Item -ItemType Directory -Path $scratch -Force | Out-Null
$testRoot = Join-Path $scratch ("devisia-scanner-test-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot | Out-Null
try {
    $plan = & $script -Action Plan -Profile Qualification -KitRoot $testRoot
    if ($plan.ProjectRef -ne 'vibvekzkhadsiabfvhkp' -or -not $plan.InstallsNothing) {
        throw 'Plan did not stay offline and non-installing.'
    }
    # No interactive UI in CI. Exercise the notification branch with a stub,
    # including a failed Windows delivery and the non-interactive override.
    & {
        $null = . $script -Action Plan -Profile Qualification -KitRoot $testRoot
        $null = New-Item -ItemType Directory -Path $runtime -Force
        $calls = [Collections.Generic.List[bool]]::new()
        function Send-ScannerNotice([switch] $TestOnly) {
            $calls.Add([bool]$TestOnly)
            if ($calls.Count -gt 1) { throw 'Synthetic Windows delivery failure.' }
            return 32001
        }
        Notify-LocalProblem 'WORKER_TEST'
        Notify-LocalProblem 'WORKER_TEST'
        $NoPopup = $true
        Notify-LocalProblem 'WORKER_TEST'
        $lines = @(Get-Content -LiteralPath $alertFile)
        if ($calls.Count -ne 2 -or $calls.Contains($true) -or
            @($lines -match 'WORKER_TEST$').Count -ne 3 -or
            @($lines -match 'NOTICE_UNAVAILABLE$').Count -ne 1) {
            throw 'Notification was lost, repeated, or blocked supervision.'
        }
    }
    $probe = & $script -Action TestNotification -Profile Qualification -KitRoot $testRoot -NoPopup
    if ($probe -ne 'notice_suppressed') { throw 'Interactive probe must respect -NoPopup.' }
    $rejected = $false
    try { & $script -Action TestNotification -Profile Production -KitRoot $testRoot }
    catch { $rejected = $_.Exception.Message -match 'Qualification' }
    if (-not $rejected) { throw 'Interactive probe escaped the qualification profile.' }
    # A short-lived reader (for example Status) may still own the old file
    # without sharing delete access when a new state becomes available.
    & {
        $null = . $script -Action Plan -Profile Qualification -KitRoot $testRoot
        $state = Join-Path $runtime 'state-reader-test.json'
        Write-AtomicJson $state @{ revision = 1 }
        if (-not ('Devisia.ScannerTestReader' -as [type])) {
            Add-Type -Namespace Devisia -Name ScannerTestReader -MemberDefinition @'
            public static async System.Threading.Tasks.Task HoldForRead(string path) {
                using (var stream = System.IO.File.Open(path, System.IO.FileMode.Open,
                    System.IO.FileAccess.Read, System.IO.FileShare.Read)) {
                    await System.Threading.Tasks.Task.Delay(250).ConfigureAwait(false);
                }
            }
'@
        }
        $reader = [Devisia.ScannerTestReader]::HoldForRead($state)
        try { Write-AtomicJson $state @{ revision = 2 } }
        finally { $null = $reader.GetAwaiter().GetResult() }
        if ((Read-Json $state).revision -ne 2) { throw 'A temporary reader hid a new status.' }
    }
    $prepared = & $script -Action PrepareAutostart -Profile Qualification -KitRoot $testRoot
    $taskFile = Join-Path $testRoot 'runtime/Qualification/Devisia-Scanner-Qualification.xml'
    if (-not (Test-Path -LiteralPath $taskFile -PathType Leaf)) { throw 'Autostart XML was not prepared.' }
    $xml = Get-Content -Raw -LiteralPath $taskFile
    if ($xml -notmatch '<RunLevel>LeastPrivilege</RunLevel>' -or
        $xml -notmatch '-WindowStyle Hidden -File' -or
        $xml -notmatch '<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>' -or
        $xml -match 'Bearer|scanner-token|SecureString') {
        throw 'Autostart XML is unsafe or incomplete.'
    }
    if (($prepared -join "`n") -notmatch 'prepared_not_installed') { throw 'Preparation did not state its non-installed status.' }
    try {
        & $script -Action Plan -Profile Production -NoPopup
        throw 'Production accepted disabled local alerts.'
    } catch {
        if ($_.Exception.Message -notmatch 'garde-fous de supervision') { throw }
    }
    try {
        & $script -Action Start -Profile Qualification -KitRoot $testRoot
        throw 'Start accepted an incomplete kit.'
    } catch {
        if ($_.Exception.Message -notmatch 'Dépendance du scanner absente') { throw }
    }

    # A terminated supervisor abandons its named mutex. Windows grants that
    # mutex to the next waiter by throwing AbandonedMutexException. The new
    # supervisor must keep running instead of treating recovery as a failure.
    $runtime = Join-Path $testRoot 'runtime/Qualification'
    $vendor = Join-Path $testRoot 'clamav-1.5.5.win.x64'
    New-Item -ItemType Directory -Path $vendor -Force | Out-Null
    foreach ($name in 'clamd.exe','clamdscan.exe','freshclam.exe') {
        Set-Content -LiteralPath (Join-Path $vendor $name) -Value '' -Encoding ascii
    }
    Set-Content -LiteralPath (Join-Path $testRoot 'worker-portable.py') -Value '' -Encoding ascii
    Set-Content -LiteralPath (Join-Path $runtime 'clamd.conf') -Value @(
        'TCPSocket 23312'
        'TCPAddr 127.0.0.1'
    ) -Encoding ascii
    Set-Content -LiteralPath (Join-Path $runtime 'freshclam.conf') -Value '' -Encoding ascii
    @{
        projectRef = 'vibvekzkhadsiabfvhkp'
        organizationId = '00000000-0000-4000-8000-000000000001'
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $runtime '.env.scanner.local') -Encoding utf8NoBOM
    ConvertTo-SecureString ('T' * 43) -AsPlainText -Force |
        Export-Clixml -LiteralPath (Join-Path $runtime 'scanner-token.dpapi')

    Set-Content -LiteralPath (Join-Path $runtime 'clamd.conf') -Value @(
        'TCPSocket 23312'
        'TCPAddr 0.0.0.0'
    ) -Encoding ascii
    try {
        & $script -Action Start -Profile Qualification -KitRoot $testRoot -NoPopup
        throw 'Start accepted a non-loopback ClamAV configuration.'
    } catch {
        if ($_.Exception.Message -notmatch 'uniquement sur 127\.0\.0\.1') { throw }
    }
    Set-Content -LiteralPath (Join-Path $runtime 'clamd.conf') -Value @(
        'TCPSocket 23312'
        'TCPAddr 127.0.0.1'
    ) -Encoding ascii

    $mutexHash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData(
        [Text.Encoding]::UTF8.GetBytes("$([IO.Path]::GetFullPath($testRoot))|Qualification"))).Substring(0, 24)
    $mutexName = "Local\DevisiaScanner-$mutexHash"
    $ready = Join-Path $testRoot 'mutex.ready'
    $pwsh = (Get-Process -Id $PID).Path
    $holderCommand = @"
`$mutex = [Threading.Mutex]::new(`$false, '$mutexName')
`$null = `$mutex.WaitOne()
Set-Content -LiteralPath '$($ready.Replace("'", "''"))' -Value ready -Encoding ascii
Start-Sleep -Seconds 30
"@
    $holder = Start-Process -FilePath $pwsh -WindowStyle Hidden -PassThru -ArgumentList @(
        '-NoProfile','-NonInteractive','-Command',$holderCommand
    )
    $deadline = [datetime]::UtcNow.AddSeconds(5)
    while (-not (Test-Path -LiteralPath $ready) -and [datetime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 50
    }
    if (-not (Test-Path -LiteralPath $ready)) { throw 'Mutex crash fixture did not become ready.' }
    $holder.Kill()
    $holder.WaitForExit()

    $supervisorOut = Join-Path $testRoot 'supervisor.out.log'
    $supervisorError = Join-Path $testRoot 'supervisor.error.log'
    $supervisor = Start-Process -FilePath $pwsh -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput $supervisorOut -RedirectStandardError $supervisorError -ArgumentList @(
        "-NoProfile -NonInteractive -File `"$script`" -Action RunSupervisor -Profile Qualification -KitRoot `"$testRoot`" -NoPopup"
    )
    Start-Sleep -Milliseconds 750
    if ($supervisor.HasExited) {
        $details = if (Test-Path -LiteralPath $supervisorError) {
            (Get-Content -Raw -LiteralPath $supervisorError).Trim()
        } else { '' }
        throw "An abandoned mutex prevented supervisor crash recovery. $details"
    }
    Set-Content -LiteralPath (Join-Path $runtime 'supervisor.stop') -Value stop -Encoding ascii
    if (-not $supervisor.WaitForExit(8000)) {
        $supervisor.Kill()
        throw 'Recovered supervisor did not honor its stop request.'
    }
    Write-Output 'SCANNER_LAUNCHER_TESTS_OK'
} finally {
    $resolved = [IO.Path]::GetFullPath($testRoot)
    if (-not $KeepArtifacts -and $resolved.StartsWith($scratch, [StringComparison]::OrdinalIgnoreCase)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
