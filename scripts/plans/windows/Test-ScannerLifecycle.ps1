[CmdletBinding()]
param(
    [string] $ScratchRoot = [IO.Path]::GetTempPath(),
    [switch] $KeepArtifacts
)

$ErrorActionPreference = 'Stop'
$scanner = Join-Path $PSScriptRoot 'Scanner-Documents.ps1'
$fixtureRoot = Join-Path $PSScriptRoot 'test-fixtures'
. (Join-Path $fixtureRoot 'TestWorkspace.ps1')
$scratch = [IO.Path]::GetFullPath($ScratchRoot)
$kit = New-ScannerTestWorkspace -ScratchRoot $scratch -Prefix 'devisia-scanner-lifecycle-'
$runtime = Join-Path $kit 'runtime/Qualification'
$vendor = Join-Path $kit 'clamav-1.5.5.win.x64'
New-Item -ItemType Directory -Path $runtime,$vendor -Force | Out-Null

function Read-State {
    $path = Join-Path $runtime 'status.json'
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
    try { return Get-Content -Raw -LiteralPath $path | ConvertFrom-Json } catch { return $null }
}

function Wait-State([scriptblock] $Condition, [int] $Seconds = 12, [string] $Label = 'unspecified') {
    $deadline = [datetime]::UtcNow.AddSeconds($Seconds)
    do {
        $state = Read-State
        if ($state -and (& $Condition $state)) { return $state }
        Start-Sleep -Milliseconds 100
    } while ([datetime]::UtcNow -lt $deadline)
    throw "Scanner state did not converge [$Label]. Last state: $((Read-State) | ConvertTo-Json -Compress)"
}

function Invoke-Scanner([string] $Action) {
    $output = & $scanner -Action $Action -Profile Qualification -KitRoot $kit `
        -FreshClamTimeoutSeconds 2 -WorkerSignalTimeoutSeconds 3 -NoPopup
    if ($LASTEXITCODE) { throw "Scanner action $Action failed with $LASTEXITCODE" }
    return @($output)
}

try {
    $compiler = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'The Windows C# compiler fixture is unavailable.' }
    $fake = Join-Path $kit 'ScannerFake.exe'
    & $compiler /nologo /target:exe "/out:$fake" (Join-Path $fixtureRoot 'ScannerFake.cs')
    if ($LASTEXITCODE -ne 0) { throw 'The offline scanner fixture did not compile.' }
    foreach ($name in 'clamd.exe','clamdscan.exe','freshclam.exe') {
        Copy-Item -LiteralPath $fake -Destination (Join-Path $vendor $name)
    }
    Copy-Item -LiteralPath (Join-Path $fixtureRoot 'worker-fake.py') -Destination (Join-Path $kit 'worker-portable.py')
    Set-Content -LiteralPath (Join-Path $runtime 'clamd.conf') -Value @(
        'TCPSocket 23312'
        'TCPAddr 127.0.0.1'
    ) -Encoding ascii
    Set-Content -LiteralPath (Join-Path $runtime 'freshclam.conf') -Value '# offline fixture' -Encoding ascii
    [datetime]::UtcNow.ToString('yyyy-MM-dd') | Set-Content -LiteralPath (Join-Path $runtime 'freshclam-utc.txt') -Encoding ascii
    @{
        projectRef = 'vibvekzkhadsiabfvhkp'
        organizationId = '00000000-0000-4000-8000-000000000001'
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $runtime '.env.scanner.local') -Encoding utf8NoBOM
    ConvertTo-SecureString ('T' * 43) -AsPlainText -Force |
        Export-Clixml -LiteralPath (Join-Path $runtime 'scanner-token.dpapi')

    # A stale status left by a crash must not make Start return before this run
    # has actually reached running state.
    @{
        schema = 1; profile = 'Qualification'; projectRef = 'vibvekzkhadsiabfvhkp'
        organization = '00000000-0000-4000-8000-000000000001'; state = 'running'
        code = 'READY'; observedAt = '2000-01-01T00:00:00Z'
    } | ConvertTo-Json -Compress | Set-Content -LiteralPath (Join-Path $runtime 'status.json') -Encoding utf8NoBOM
    Set-Content -LiteralPath (Join-Path $runtime 'clamd.delay') -Value delay -Encoding ascii
    $startedAt = [datetime]::UtcNow
    [void](Invoke-Scanner Start)
    $state = Read-State
    if ($state.state -ne 'running' -or [datetime]$state.observedAt -lt $startedAt) {
        throw 'Start trusted a stale running status left by a previous process.'
    }
    Remove-Item -LiteralPath (Join-Path $runtime 'clamd.delay') -Force

    $firstSupervisor = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'supervisor.json') | ConvertFrom-Json).Id
    $firstClamd = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'clamd.json') | ConvertFrom-Json).Id
    $firstWorker = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'worker.json') | ConvertFrom-Json).Id
    $secondStart = Invoke-Scanner Start
    if (($secondStart -join "`n") -notmatch "supervisor_running $firstSupervisor") {
        throw 'Second Start did not reuse the active supervisor.'
    }
    if (@(Get-Process -Name clamd -ErrorAction SilentlyContinue | Where-Object Path -CEQ (Join-Path $vendor 'clamd.exe')).Count -ne 1) {
        throw 'More than one managed engine is running.'
    }

    # A successful update must expose its restart phase and cannot publish
    # READY again until the replacement worker has completed a healthy poll.
    Set-Content -LiteralPath (Join-Path $runtime 'clamd.delay') -Value delay -Encoding ascii
    [void](Invoke-Scanner Update)
    $successfulUpdateRestart = Wait-State {
        param($value) $value.state -eq 'starting' -and $value.code -eq 'STARTING_AFTER_SIGNATURE_UPDATE'
    }
    [void](Wait-State { param($value) $value.state -eq 'running' -and $value.code -eq 'READY' })
    Remove-Item -LiteralPath (Join-Path $runtime 'clamd.delay') -Force
    $firstClamd = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'clamd.json') | ConvertFrom-Json).Id
    $firstWorker = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'worker.json') | ConvertFrom-Json).Id

    # A living worker reporting a broker outage must degrade the supervisor,
    # alert once, keep its PID and recover after the next healthy local poll.
    Set-Content -LiteralPath (Join-Path $runtime 'worker.poll-status') -Value broker_rate_limited -Encoding ascii
    [void](Wait-State { param($value) $value.state -eq 'degraded' -and $value.code -eq 'WORKER_BROKER_RATE_LIMITED' })
    $workerDuringOutage = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'worker.json') | ConvertFrom-Json).Id
    if ($workerDuringOutage -ne $firstWorker -or -not (Get-Process -Id $firstWorker -ErrorAction SilentlyContinue)) {
        throw 'A broker outage restarted or stopped the living consumer.'
    }
    Remove-Item -LiteralPath (Join-Path $runtime 'worker.poll-status') -Force
    [void](Wait-State { param($value) $value.state -eq 'running' -and $value.code -eq 'READY' })

    # A stale worker signal is fail-closed, alerts locally, then restarts only
    # the owned local stack and recovers after the cooperative stop.
    Set-Content -LiteralPath (Join-Path $runtime 'worker.freeze-state') -Value freeze -Encoding ascii
    [void](Wait-State { param($value) $value.state -eq 'degraded' -and $value.code -eq 'WORKER_SIGNAL_STALE' } 10)
    Remove-Item -LiteralPath (Join-Path $runtime 'worker.freeze-state') -Force
    [void](Wait-State { param($value) $value.state -eq 'running' -and $value.code -eq 'READY' } 15)
    $workerAfterStale = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'worker.json') | ConvertFrom-Json).Id
    if ($workerAfterStale -eq $firstWorker) { throw 'A stale worker signal did not trigger a supervised recovery.' }

    # Crash a running consumer once. The supervisor must replace only that
    # managed process and keep the stack available.
    Set-Content -LiteralPath (Join-Path $runtime 'worker.crash-running') -Value crash -Encoding ascii
    $deadline = [datetime]::UtcNow.AddSeconds(25)
    do {
        Start-Sleep -Milliseconds 100
        $workerRecord = Get-Content -Raw -LiteralPath (Join-Path $runtime 'worker.json') | ConvertFrom-Json
    } while ($workerRecord.Id -eq $workerAfterStale -and [datetime]::UtcNow -lt $deadline)
    if ($workerRecord.Id -eq $workerAfterStale -or -not (Get-Process -Id $workerRecord.Id -ErrorAction SilentlyContinue)) {
        throw 'The consumer did not recover after its simulated crash.'
    }
    [void](Wait-State { param($value) $value.state -eq 'running' })
    $clamdBeforeUpdate = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'clamd.json') | ConvertFrom-Json).Id
    $workerBeforeUpdate = $workerRecord.Id

    # A hung daily update must be killed by its watchdog, alert locally, keep
    # the old fresh signatures under verification and expose a degraded state
    # instead of claiming READY.
    Set-Content -LiteralPath (Join-Path $runtime 'freshclam.hang') -Value hang -Encoding ascii
    Set-Content -LiteralPath (Join-Path $runtime 'clamd.delay') -Value delay -Encoding ascii
    [void](Invoke-Scanner Update)
    $failedUpdateRunning = Wait-State { param($value) $value.state -eq 'updating' -and $value.code -eq 'SIGNATURE_UPDATE_RUNNING' } -Label 'failed-update-running'
    $failedUpdateState = Wait-State { param($value) $value.state -eq 'degraded' -and $value.code -like 'FreshClam*' } 15 'failed-update-watchdog'
    $failedUpdateRestart = Wait-State { param($value) $value.state -eq 'starting' -and $value.code -eq 'STARTING_WITH_PREVIOUS_SIGNATURES' } 45 'failed-update-restart'
    $degraded = Wait-State { param($value) $value.state -eq 'degraded' -and $value.code -eq 'SIGNATURE_UPDATE_RETRY_PENDING' } 45 'failed-update-degraded'
    Remove-Item -LiteralPath (Join-Path $runtime 'clamd.delay') -Force
    $alertPath = Join-Path $runtime 'scanner-alert.log'
    if (-not (Test-Path -LiteralPath $alertPath -PathType Leaf)) {
        throw 'The failed update did not create a local alert record.'
    }
    $alerts = Get-Content -Raw -LiteralPath $alertPath
    if ($alerts -notmatch 'WORKER_BROKER_RATE_LIMITED' -or $alerts -notmatch 'WORKER_SIGNAL_STALE' -or
        $alerts -notmatch 'WORKER_EXITED' -or $alerts -notmatch 'FreshClam') {
        throw 'The failed signature update was hidden by an earlier process alert.'
    }
    if (Get-Process -Name freshclam -ErrorAction SilentlyContinue |
        Where-Object Path -CEQ (Join-Path $vendor 'freshclam.exe')) {
        throw 'FreshClam watchdog left its owned process running.'
    }
    $currentClamd = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'clamd.json') | ConvertFrom-Json).Id
    $currentWorker = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'worker.json') | ConvertFrom-Json).Id
    if ($currentClamd -eq $clamdBeforeUpdate -or $currentWorker -eq $workerBeforeUpdate) {
        throw 'Update did not restart the managed stack.'
    }

    [void](Invoke-Scanner Stop)
    if (Get-Process -Id $currentClamd,$currentWorker -ErrorAction SilentlyContinue) {
        throw 'Stop left a managed engine or consumer running.'
    }

    # A stop requested while FreshClam is running must finish that bounded
    # update attempt without starting a new engine or consumer afterward.
    $pwsh = (Get-Process -Id $PID).Path
    $stopUpdateOut = Join-Path $kit 'stop-during-update.out.log'
    $stopUpdateErr = Join-Path $kit 'stop-during-update.error.log'
    $stopUpdateArguments = "-NoProfile -NonInteractive -File `"$scanner`" -Action RunSupervisor -Profile Qualification -KitRoot `"$kit`" -FreshClamTimeoutSeconds 2 -WorkerSignalTimeoutSeconds 3 -NoPopup"
    $stopUpdateSupervisor = Start-Process -FilePath $pwsh -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput $stopUpdateOut -RedirectStandardError $stopUpdateErr `
        -ArgumentList $stopUpdateArguments
    [void](Wait-State { param($value) $value.state -eq 'updating' -and $value.code -eq 'SIGNATURE_UPDATE_RUNNING' })
    $freshDeadline = [datetime]::UtcNow.AddSeconds(5)
    do {
        $freshProcess = Get-Process -Name freshclam -ErrorAction SilentlyContinue |
            Where-Object Path -CEQ (Join-Path $vendor 'freshclam.exe') |
            Select-Object -First 1
        if (-not $freshProcess) { Start-Sleep -Milliseconds 50 }
    } while (-not $freshProcess -and [datetime]::UtcNow -lt $freshDeadline)
    if (-not $freshProcess) { throw 'FreshClam did not enter the bounded update fixture.' }
    if ((Invoke-Scanner Stop) -notcontains 'supervisor_stopped') {
        throw 'Stop failed to find a supervisor started directly at logon.'
    }
    if (-not $stopUpdateSupervisor.WaitForExit(10000)) {
        $stopUpdateSupervisor.Kill()
        throw 'Stop requested during FreshClam did not stop the supervisor cooperatively.'
    }
    $stoppedAfterUpdate = Read-State
    if ($stoppedAfterUpdate.state -ne 'stopped' -or $stoppedAfterUpdate.code -notlike 'STOPPED_*') {
        throw 'Stop during FreshClam left an incoherent final state.'
    }
    $clamdAfterStopUpdate = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'clamd.json') | ConvertFrom-Json).Id
    $workerAfterStopUpdate = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'worker.json') | ConvertFrom-Json).Id
    if ($clamdAfterStopUpdate -ne $currentClamd -or $workerAfterStopUpdate -ne $currentWorker -or
        (Get-Process -Id $clamdAfterStopUpdate,$workerAfterStopUpdate -ErrorAction SilentlyContinue)) {
        throw 'Stop during FreshClam relaunched the managed stack.'
    }

    # A foreign listener must remain untouched. RunSupervisor stays degraded
    # until Stop and records the refusal without starting the fake engine.
    Remove-Item -LiteralPath (Join-Path $runtime 'freshclam.hang') -Force
    [datetime]::UtcNow.ToString('yyyy-MM-dd') | Set-Content -LiteralPath (Join-Path $runtime 'freshclam-utc.txt') -Encoding ascii
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 23312)
    $listener.Start()
    try {
        $out = Join-Path $kit 'port-occupied.out.log'
        $err = Join-Path $kit 'port-occupied.error.log'
        $arguments = "-NoProfile -NonInteractive -File `"$scanner`" -Action RunSupervisor -Profile Qualification -KitRoot `"$kit`""
        $portSupervisor = Start-Process -FilePath $pwsh -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput $out -RedirectStandardError $err -ArgumentList ($arguments + ' -FreshClamTimeoutSeconds 2 -WorkerSignalTimeoutSeconds 3 -NoPopup')
        [void](Wait-State { param($value) $value.state -eq 'degraded' -and $value.code -like 'Port_local_occup*' })
        if ($portSupervisor.HasExited) { throw 'Port conflict terminated supervision instead of staying safely degraded.' }
        $registered = (Get-Content -Raw -LiteralPath (Join-Path $runtime 'supervisor.json') | ConvertFrom-Json).Id
        if ($registered -ne $portSupervisor.Id -or
            (Invoke-Scanner Status) -notcontains "supervisor_running $registered" -or
            (Invoke-Scanner Start) -notcontains "supervisor_running $registered") {
            throw 'The direct logon process did not own the registered supervisor identity.'
        }
        if ((Invoke-Scanner Stop) -notcontains 'supervisor_stopped') {
            throw 'A direct supervisor could not be stopped through the launcher.'
        }
        if (-not $portSupervisor.WaitForExit(8000)) {
            $portSupervisor.Kill()
            throw 'Port-conflict supervisor did not stop cooperatively.'
        }
        if (-not $listener.Server.IsBound) { throw 'The foreign listener was modified by the scanner.' }
    } finally {
        $listener.Stop()
    }

    [pscustomobject]@{
        Result = 'SCANNER_LIFECYCLE_TESTS_OK'
        Kit = $kit
        Network = 'loopback_only'
        PermanentInstallation = $false
        ExternalService = $false
        UpdateStates = @(
            "$($successfulUpdateRestart.state):$($successfulUpdateRestart.code)"
            "$($failedUpdateRunning.state):$($failedUpdateRunning.code)"
            "$($failedUpdateState.state):$($failedUpdateState.code)"
            "$($failedUpdateRestart.state):$($failedUpdateRestart.code)"
            "$($degraded.state):$($degraded.code)"
            "$($stoppedAfterUpdate.state):$($stoppedAfterUpdate.code)"
        )
        Scenarios = @('stale_start','single_instance','worker_poll_degraded','worker_poll_recovery','worker_signal_stale','worker_signal_recovery','worker_crash','update_state','update_restart_state','update_watchdog','distinct_alerts','stop_during_update','clean_stop','port_occupied','direct_supervisor_identity')
    }
} finally {
    try { & $scanner -Action Stop -Profile Qualification -KitRoot $kit | Out-Null } catch {}
    if (-not $KeepArtifacts) { Remove-ScannerTestWorkspace -Path $kit -ScratchRoot $scratch -Prefix 'devisia-scanner-lifecycle-' }
}
