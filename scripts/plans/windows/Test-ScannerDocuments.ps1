param(
    [string] $ScratchRoot = [IO.Path]::GetTempPath(),
    [switch] $KeepArtifacts
)

$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'Scanner-Documents.ps1'
. (Join-Path $PSScriptRoot 'test-fixtures/TestWorkspace.ps1')
$tokens = $null
$parseErrors = $null
$null = [Management.Automation.Language.Parser]::ParseFile($script, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw "PowerShell parse failed: $($parseErrors[0].Message)" }

function Expect-Failure([scriptblock] $Operation, [string] $Pattern) {
    try { & $Operation; throw "Expected failure: $Pattern" }
    catch { if ($_.Exception.Message -notmatch $Pattern) { throw } }
}

$scratch = [IO.Path]::GetFullPath($ScratchRoot)
$testRoot = New-ScannerTestWorkspace -ScratchRoot $scratch -Prefix 'devisia-scanner-test-'
$oldCvdCertsDirectory = $env:CVD_CERTS_DIR
try {
    $env:CVD_CERTS_DIR = $null
    $plan = & $script -Action Plan -Profile Qualification -KitRoot $testRoot
    if ($plan.ProjectRef -ne 'vibvekzkhadsiabfvhkp' -or -not $plan.InstallsNothing) {
        throw 'Plan did not stay offline and non-installing.'
    }
    $productionPlan = & $script -Action Plan -Profile Production `
        -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $testRoot
    if ($productionPlan.ProjectRef -ne 'fwuwzoxanrmsobwfnbxe' -or
        $productionPlan.PSObject.Properties.Name -contains 'Organization' -or
        $productionPlan.PSObject.Properties.Name -contains 'TokenFile' -or
        $productionPlan.PSObject.Properties.Name -contains 'KitRoot') {
        throw 'Production plan exposed local profile details.'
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
    $certificateDirectory = Join-Path $vendor 'certs'
    New-Item -ItemType Directory -Path $vendor,$certificateDirectory -Force | Out-Null
    foreach ($name in 'clamd.exe','clamdscan.exe','freshclam.exe') {
        Set-Content -LiteralPath (Join-Path $vendor $name) -Value '' -Encoding ascii
    }
    Set-Content -LiteralPath (Join-Path $testRoot 'worker-portable.py') -Value '' -Encoding ascii
    Set-Content -LiteralPath (Join-Path $runtime 'clamd.conf') -Value @(
        'TCPSocket 23312'
        'TCPAddr 127.0.0.1'
    ) -Encoding ascii

    $productionRuntime = Join-Path $testRoot 'runtime/Production'
    New-Item -ItemType Directory -Path $productionRuntime -Force | Out-Null
    $certificate = Join-Path $certificateDirectory 'clamav.crt'
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'test-fixtures/clamav.crt') -Destination $certificate
    $quotedCertificateDirectory = '"' + $certificateDirectory + '"'
    Set-Content -LiteralPath (Join-Path $productionRuntime 'clamd.conf') -Value @(
        'TCPSocket 23313'
        'TCPAddr 127.0.0.1'
        "CVDCertsDirectory $quotedCertificateDirectory"
    ) -Encoding ascii
    Set-Content -LiteralPath (Join-Path $productionRuntime 'freshclam.conf') -Value `
        "CVDCertsDirectory $quotedCertificateDirectory" -Encoding ascii
    $productionToken = Join-Path $productionRuntime 'scanner-token.dpapi'
    ConvertTo-SecureString ('P' * 43) -AsPlainText -Force |
        Export-Clixml -LiteralPath $productionToken
    @{
        projectRef = 'fwuwzoxanrmsobwfnbxe'
        organizationId = '00000000-0000-4000-8000-000000000002'
        tokenFile = $productionToken
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $productionRuntime '.env.scanner.local') -Encoding utf8NoBOM
    $preflight = & $script -Action Preflight -Profile Production `
        -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $testRoot
    if ($preflight.NetworkContact -ne $false -or $preflight.ProcessStarted -ne $false -or
        $preflight.Loopback -ne '127.0.0.1:23313') {
        throw 'Production preflight was not offline and loopback-only.'
    }
    $env:CVD_CERTS_DIR = 'D:\Foreign Scanner\certs'
    Expect-Failure { & $script -Action Preflight -Profile Production `
        -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $testRoot } `
        'PRODUCTION_CERTIFICATE_ENVIRONMENT_REFUSED'
    $env:CVD_CERTS_DIR = $null
    $originalCertificate = [IO.File]::ReadAllBytes($certificate)
    $modifiedCertificate = [byte[]]$originalCertificate.Clone()
    $modifiedCertificate[100] = $modifiedCertificate[100] -bxor 1
    [IO.File]::WriteAllBytes($certificate,$modifiedCertificate)
    & {
        $null = . $script -Action Plan -Profile Production `
            -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $testRoot
        Expect-Failure { Update-Signatures } 'PRODUCTION_CERTIFICATE_PIN_MISMATCH'
        Expect-Failure { Start-Clam } 'PRODUCTION_CERTIFICATE_PIN_MISMATCH'
    }
    foreach ($productionAction in 'Preflight','Start','RunSupervisor','Update','Once') {
        Expect-Failure { & $script -Action $productionAction -Profile Production `
            -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $testRoot } 'PRODUCTION_CERTIFICATE_PIN_MISMATCH'
    }
    if ((Test-Path -LiteralPath (Join-Path $productionRuntime 'supervisor.json')) -or
        (Test-Path -LiteralPath (Join-Path $productionRuntime 'clamd.json'))) {
        throw 'Certificate rejection started a Production process.'
    }
    $damagedStatus = (& $script -Action Status -Profile Production -KitRoot $testRoot) -join "`n"
    if ($damagedStatus -notmatch 'supervisor_stopped') { throw 'Status was blocked by certificate damage.' }
    $damagedStop = @(& $script -Action Stop -Profile Production -KitRoot $testRoot)
    if ($damagedStop -notcontains 'worker_stopped clamd_stopped') { throw 'Stop was blocked by certificate damage.' }
    [IO.File]::WriteAllBytes($certificate,$originalCertificate)

    $savedCertificate = Join-Path $productionRuntime 'clamav.crt.saved'
    Move-Item -LiteralPath $certificate -Destination $savedCertificate
    Expect-Failure { & $script -Action Preflight -Profile Production `
        -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $testRoot } 'PRODUCTION_CERTIFICATE_INVENTORY_REFUSED'
    $missingStatus = (& $script -Action Status -Profile Production -KitRoot $testRoot) -join "`n"
    if ($missingStatus -notmatch 'supervisor_stopped') { throw 'Status was blocked by a missing certificate.' }
    [void](& $script -Action Stop -Profile Production -KitRoot $testRoot)
    Move-Item -LiteralPath $savedCertificate -Destination $certificate

    Set-Content -LiteralPath (Join-Path $certificateDirectory 'unexpected.crt') -Value 'refused' -Encoding ascii
    Expect-Failure { & $script -Action Preflight -Profile Production `
        -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $testRoot } 'PRODUCTION_CERTIFICATE_INVENTORY_REFUSED'
    Remove-Item -LiteralPath (Join-Path $certificateDirectory 'unexpected.crt') -Force

    Set-Content -LiteralPath (Join-Path $productionRuntime 'freshclam.conf') -Value '# missing cert directory' -Encoding ascii
    Expect-Failure { & $script -Action Preflight -Profile Production `
        -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $testRoot } `
        'PRODUCTION_CERTIFICATE_DIRECTIVE_REFUSED:freshclam\.conf'
    Set-Content -LiteralPath (Join-Path $productionRuntime 'freshclam.conf') -Value `
        "CVDCertsDirectory $quotedCertificateDirectory" -Encoding ascii
    @{
        schema = 1; profile = 'Production'; projectRef = 'fwuwzoxanrmsobwfnbxe'
        organization = '00000000-0000-4000-8000-000000000002'; state = 'stopped'
        code = 'STOPPED_CLEAN'; observedAt = [datetime]::UtcNow.ToString('o')
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $productionRuntime 'status.json') -Encoding utf8NoBOM
    $global:LASTEXITCODE = 77
    $productionStatus = (& $script -Action Status -Profile Production -KitRoot $testRoot) -join "`n"
    if ($productionStatus -match '00000000-0000-4000-8000-000000000002|scanner-token|\.clixml') {
        throw 'Production status exposed an organization or local vault path.'
    }
    if ($LASTEXITCODE -ne 0) { throw 'A missing task leaked the schtasks exit code through Status.' }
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
    $env:CVD_CERTS_DIR = $oldCvdCertsDirectory
    if (-not $KeepArtifacts) { Remove-ScannerTestWorkspace -Path $testRoot -ScratchRoot $scratch -Prefix 'devisia-scanner-test-' }
}
