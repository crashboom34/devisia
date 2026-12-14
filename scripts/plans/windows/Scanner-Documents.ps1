[CmdletBinding()]
param(
    [ValidateSet('Plan','Preflight','Start','RunSupervisor','Status','Update','Once','Stop','PrepareAutostart','TestNotification')]
    [string] $Action = 'Status',
    [ValidateSet('Qualification','Production')]
    [string] $Profile = 'Qualification',
    [string] $ProductionRelease,
    [string] $KitRoot = $PSScriptRoot,
    [ValidateRange(1, 900)]
    [int] $FreshClamTimeoutSeconds = 300,
    [ValidateRange(3, 600)]
    [int] $WorkerSignalTimeoutSeconds = 150,
    [switch] $NoPopup
)

$ErrorActionPreference = 'Stop'
$env:TZ = 'UTC'
$KitRoot = [IO.Path]::GetFullPath($KitRoot)
$runtime = Join-Path $KitRoot "runtime/$Profile"
$vendor = Join-Path $KitRoot 'clamav-1.5.5.win.x64'
$engine = Join-Path $vendor 'clamd.exe'
$client = Join-Path $vendor 'clamdscan.exe'
$fresh = Join-Path $vendor 'freshclam.exe'
$certificateDirectory = Join-Path $vendor 'certs'
$certificate = Join-Path $certificateDirectory 'clamav.crt'
$certificateSha256 = '60200E4B4B1B1B7257BB4550487AEB142034341F3300A8526E77A3134A940E9D'
$certificateBytes = 1976
$adapter = Join-Path $KitRoot 'worker-portable.py'
$config = Join-Path $runtime 'clamd.conf'
$updateConfig = Join-Path $runtime 'freshclam.conf'
$updateStamp = Join-Path $runtime 'freshclam-utc.txt'
$workLog = Join-Path $runtime 'worker.log'
$stateFile = Join-Path $runtime 'status.json'
$alertFile = Join-Path $runtime 'scanner-alert.log'
$stopRequest = Join-Path $runtime 'supervisor.stop'
$updateRequest = Join-Path $runtime 'supervisor.update'
$reference = 'vibvekzkhadsiabfvhkp'
$port = 23312
$tokenFile = Join-Path $runtime 'scanner-token.dpapi'
$organization = 'not-configured'
if ($Profile -eq 'Production') {
    $reference = 'fwuwzoxanrmsobwfnbxe'
    $port = 23313
}
$profileConfig = Join-Path $runtime '.env.scanner.local'
if (Test-Path -LiteralPath $profileConfig -PathType Leaf) {
    $localProfile = Get-Content -Raw -LiteralPath $profileConfig | ConvertFrom-Json
    if ($localProfile.projectRef -cne $reference) { throw 'Référence du profil local refusée.' }
    $organization = [string]$localProfile.organizationId
    if ($localProfile.tokenFile) { $tokenFile = [IO.Path]::GetFullPath([string]$localProfile.tokenFile) }
}
$endpoint = "https://$reference.supabase.co/functions/v1/process-plan-scan-job"
$releaseAllowed = $Profile -ne 'Production' -or $ProductionRelease -ceq $reference
$mutexHash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData(
    [Text.Encoding]::UTF8.GetBytes("$KitRoot|$Profile"))).Substring(0, 24)
$supervisorMutexName = "Local\DevisiaScanner-$mutexHash"
if ($Profile -eq 'Production' -and
    ($NoPopup -or $FreshClamTimeoutSeconds -ne 300 -or $WorkerSignalTimeoutSeconds -ne 150)) {
    throw 'Les garde-fous de supervision de production ne peuvent pas être relâchés.'
}

function Write-AtomicJson([string] $Path, [hashtable] $Value) {
    $temporary = "$Path.$PID.tmp"
    $Value | ConvertTo-Json -Depth 4 -Compress | Set-Content -LiteralPath $temporary -Encoding utf8NoBOM
    # Replace in one operation on the same volume. A short-lived external
    # reader can deny a rename while holding the old file on Windows.
    for ($attempt = 0; ; $attempt++) {
        try {
            [IO.File]::Move($temporary, $Path, $true)
            return
        } catch {
            $cause = $_.Exception.GetBaseException()
            $win32 = $cause.HResult -band 0xffff
            if ($attempt -ge 20 -or $win32 -notin 5,32,33) { throw }
            Start-Sleep -Milliseconds 50
        }
    }
}

function Read-Json([string] $Path) {
    $stream = $null
    $reader = $null
    try {
        $stream = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read,
            [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
        $reader = [IO.StreamReader]::new($stream)
        return $reader.ReadToEnd() | ConvertFrom-Json
    } catch { return $null }
    finally {
        if ($reader) { $reader.Dispose() } elseif ($stream) { $stream.Dispose() }
    }
}

function Get-OwnedProcess([string] $Name, [string] $Image) {
    $record = Read-Json (Join-Path $runtime "$Name.json")
    if (-not $record -or $record.Id -isnot [long] -or $record.StartTicks -notmatch '^\d+$') { return $null }
    $process = Get-Process -Id $record.Id -ErrorAction SilentlyContinue
    if ($process -and -not $process.HasExited -and $process.Path -ceq $Image -and
        [string]$process.StartTime.ToUniversalTime().Ticks -ceq [string]$record.StartTicks) {
        return [pscustomobject]@{ Process = $process; Run = [string]$record.Run }
    }
    return $null
}

function Save-Process([string] $Name, [Diagnostics.Process] $Process, [string] $Run) {
    Write-AtomicJson (Join-Path $runtime "$Name.json") @{
        Id = [long]$Process.Id
        StartTicks = [string]$Process.StartTime.ToUniversalTime().Ticks
        Run = $Run
    }
}

function Set-ScannerStatus([string] $State, [string] $Code, [hashtable] $Extra = @{}) {
    $value = @{
        schema = 1
        profile = $Profile
        projectRef = $reference
        organization = $organization
        state = $State
        code = $Code
        observedAt = [datetime]::UtcNow.ToString('o')
    }
    foreach ($entry in $Extra.GetEnumerator()) { $value[$entry.Key] = $entry.Value }
    Write-AtomicJson $stateFile $value
}

function Send-ScannerNotice([switch] $TestOnly) {
    # Never address a user by name or broadcast to another desktop. WTS uses
    # the current process session and UTF-16 byte lengths, even on Windows Home.
    $sessionId = [Diagnostics.Process]::GetCurrentProcess().SessionId
    if (-not [Environment]::UserInteractive -or $sessionId -le 0) { throw 'NO_INTERACTIVE_DESKTOP' }
    if (-not ('Devisia.ScannerNotice' -as [type])) {
        Add-Type -Namespace Devisia -Name ScannerNotice -MemberDefinition @'
        [System.Runtime.InteropServices.DefaultDllImportSearchPaths(System.Runtime.InteropServices.DllImportSearchPath.System32)]
        [System.Runtime.InteropServices.DllImport("wtsapi32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
        public static extern bool WTSSendMessageW(System.IntPtr server, uint session, string title,
            uint titleBytes, string text, uint textBytes, uint style, uint seconds, out uint response, bool wait);
'@
    }
    $title = 'Devisia · Scanner documentaire'
    $message = 'Le scanner est indisponible. Les documents en attente restent protégés. Consultez la rubrique Services de Devisia.'
    $timeout = 30
    if ($TestOnly) {
        $message = 'Test de notification locale. Aucune intervention nécessaire.'
        $timeout = 5
    }
    [uint32]$response = 0
    $sent = [Devisia.ScannerNotice]::WTSSendMessageW(
        [IntPtr]::Zero, $sessionId, $title, [Text.Encoding]::Unicode.GetByteCount($title),
        $message, [Text.Encoding]::Unicode.GetByteCount($message), 0x40, $timeout, [ref]$response, [bool]$TestOnly)
    if (-not $sent) { throw 'LOCAL_NOTICE_FAILED' }
    return $response
}

function Notify-LocalProblem([string] $Code) {
    $line = "{0} {1}" -f [datetime]::UtcNow.ToString('o'), $Code
    Add-Content -LiteralPath $alertFile -Value $line -Encoding ascii
    if ((Get-Item -LiteralPath $alertFile).Length -gt 65536) {
        @(Get-Content -LiteralPath $alertFile -Tail 200) |
            Set-Content -LiteralPath $alertFile -Encoding ascii
    }
    if ($NoPopup) { return }
    try {
        # IDASYNC means that Windows accepted the notice without waiting.
        if ((Send-ScannerNotice) -ne 32001) { throw 'UNEXPECTED_NOTICE_RESPONSE' }
    } catch {
        Add-Content -LiteralPath $alertFile -Encoding ascii -Value (
            '{0} NOTICE_UNAVAILABLE' -f [datetime]::UtcNow.ToString('o'))
    }
}

function Assert-LoopbackConfiguration {
    if (-not (Test-Path -LiteralPath $profileConfig -PathType Leaf)) {
        throw 'Profil local du scanner absent.'
    }
    $directives = @(Get-Content -LiteralPath $config | ForEach-Object {
        ($_ -replace '#.*$','').Trim()
    } | Where-Object { $_ })
    $sockets = @($directives | Where-Object { $_ -match '^TCPSocket\s+' } |
        ForEach-Object { ($_ -split '\s+', 2)[1] })
    $addresses = @($directives | Where-Object { $_ -match '^TCPAddr\s+' } |
        ForEach-Object { ($_ -split '\s+', 2)[1] })
    if ($sockets.Count -ne 1 -or $sockets[0] -cne [string]$port) {
        throw 'Port ClamAV du profil local refusé.'
    }
    if ($addresses.Count -ne 1 -or $addresses[0] -cne '127.0.0.1') {
        throw 'ClamAV doit écouter uniquement sur 127.0.0.1.'
    }
}

function Assert-ProductionCertificate {
    if ($Profile -ne 'Production') { return }
    if (-not (Test-Path -LiteralPath $certificateDirectory -PathType Container)) {
        throw 'PRODUCTION_CERTIFICATE_DIRECTORY_MISSING'
    }
    $directoryItem = Get-Item -LiteralPath $certificateDirectory -Force
    if ($directoryItem.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'PRODUCTION_CERTIFICATE_DIRECTORY_LINK_REFUSED'
    }
    $items = @(Get-ChildItem -LiteralPath $certificateDirectory -Force)
    if ($items.Count -ne 1 -or $items[0].Name -cne 'clamav.crt' -or $items[0].PSIsContainer -or
        ($items[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'PRODUCTION_CERTIFICATE_INVENTORY_REFUSED'
    }
    if ($items[0].Length -ne $certificateBytes -or
        (Get-FileHash -LiteralPath $certificate -Algorithm SHA256).Hash -cne $certificateSha256) {
        throw 'PRODUCTION_CERTIFICATE_PIN_MISMATCH'
    }
    foreach ($configuration in $config,$updateConfig) {
        $directives = @(Get-Content -LiteralPath $configuration | ForEach-Object {
            ($_ -replace '#.*$','').Trim()
        } | Where-Object { $_ -match '^CVDCertsDirectory\s+' })
        if ($directives.Count -ne 1) { throw "PRODUCTION_CERTIFICATE_DIRECTIVE_REFUSED:$([IO.Path]::GetFileName($configuration))" }
        $configured = ($directives[0] -replace '^CVDCertsDirectory\s+','').Trim()
        if ($configured.Length -ge 2 -and $configured[0] -eq '"' -and $configured[$configured.Length - 1] -eq '"') {
            $configured = $configured.Substring(1, $configured.Length - 2)
        }
        try { $configured = [IO.Path]::GetFullPath($configured) }
        catch { throw "PRODUCTION_CERTIFICATE_PATH_REFUSED:$([IO.Path]::GetFileName($configuration))" }
        if ($configured -cne $certificateDirectory) {
            throw "PRODUCTION_CERTIFICATE_PATH_REFUSED:$([IO.Path]::GetFileName($configuration))"
        }
    }
    if (-not [string]::IsNullOrWhiteSpace($env:CVD_CERTS_DIR)) {
        try { $environmentDirectory = [IO.Path]::GetFullPath($env:CVD_CERTS_DIR) }
        catch { throw 'PRODUCTION_CERTIFICATE_ENVIRONMENT_REFUSED' }
        if ($environmentDirectory -cne $certificateDirectory) {
            throw 'PRODUCTION_CERTIFICATE_ENVIRONMENT_REFUSED'
        }
    }
}

function Assert-Dependencies {
    foreach ($file in $engine,$client,$fresh,$adapter,$config,$updateConfig) {
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
            throw "Dépendance du scanner absente : $file"
        }
    }
    if (-not (Test-Path -LiteralPath $tokenFile -PathType Leaf)) {
        throw "Coffre machine absent : $tokenFile"
    }
    if ($organization -notmatch '^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$') {
        throw 'Identifiant entreprise absent ou invalide.'
    }
    Assert-LoopbackConfiguration
    Assert-ProductionCertificate
}

function Get-Python {
    $command = Get-Command python -CommandType Application -ErrorAction Stop | Select-Object -First 1
    return $command.Source
}

function Get-ReadyClam {
    $owned = Get-OwnedProcess 'clamd' $engine
    if (-not $owned) { return $null }
    $listeners = @(Get-NetTCPConnection -State Listen -OwningProcess $owned.Process.Id -ErrorAction SilentlyContinue)
    if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '127.0.0.1' -or
        $listeners[0].LocalPort -ne $port) { return $null }
    $version = & (Get-Python) $adapter $client $config
    if ($LASTEXITCODE -eq 0 -and $version) { return [string]$version }
    return $null
}

function Update-Signatures {
    # A supervisor can live for days. Revalidate immediately before every
    # FreshClam launch so maintenance cannot use a replaced certificate tree.
    Assert-Dependencies
    if ((Get-OwnedProcess 'worker' (Get-Python)) -or (Get-OwnedProcess 'clamd' $engine)) {
        throw 'Le scanner doit être arrêté avant FreshClam.'
    }
    $run = [guid]::NewGuid().ToString('N')
    $process = Start-Process -FilePath $fresh -WindowStyle Hidden -PassThru `
        -ArgumentList ('--config-file="' + $updateConfig + '"') -WorkingDirectory $vendor `
        -RedirectStandardOutput (Join-Path $runtime "freshclam-$run.log") `
        -RedirectStandardError (Join-Path $runtime "freshclam-$run-error.log")
    if (-not $process.WaitForExit($FreshClamTimeoutSeconds * 1000)) {
        try { if (-not $process.HasExited) { $process.Kill() } }
        catch [InvalidOperationException] {}
        if (-not $process.WaitForExit(15000)) { throw 'FreshClam reste actif après son watchdog.' }
        throw "FreshClam watchdog timeout after $FreshClamTimeoutSeconds seconds."
    }
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) { throw "FreshClam a renvoyé le code $($process.ExitCode)." }
    [datetime]::UtcNow.ToString('yyyy-MM-dd') | Set-Content -LiteralPath $updateStamp -Encoding ascii
}

function Start-Clam {
    # Revalidate on every recovery/restart, not only when the supervisor first
    # acquires its mutex.
    Assert-Dependencies
    $owned = Get-OwnedProcess 'clamd' $engine
    if (-not $owned) {
        if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
            throw 'Port local occupé par un processus non géré.'
        }
        $run = [guid]::NewGuid().ToString('N')
        $started = Start-Process -FilePath $engine -WindowStyle Hidden -PassThru `
            -ArgumentList ('--config-file="' + $config + '"') -WorkingDirectory $vendor `
            -RedirectStandardOutput (Join-Path $runtime "clamd-$run.log") `
            -RedirectStandardError (Join-Path $runtime "clamd-$run-error.log")
        try { Save-Process 'clamd' $started $run }
        catch {
            # No client has started. Do not leave an untracked child behind.
            if (-not $started.HasExited) { $started.Kill(); [void]$started.WaitForExit(15000) }
            throw 'CLAMD_IDENTITY_UNAVAILABLE'
        }
    }
    $deadline = [datetime]::UtcNow.AddMinutes(6)
    do {
        if (-not (Get-OwnedProcess 'clamd' $engine)) { throw 'ClamAV a quitté le processus.' }
        $health = Get-ReadyClam
        if ($health) { return $health }
        Start-Sleep -Seconds 2
    } while ([datetime]::UtcNow -lt $deadline)
    throw 'ClamAV indisponible ou signatures hors fenêtre de fraîcheur.'
}

function Start-DocumentWorker([switch] $Single) {
    $python = Get-Python
    if (Get-OwnedProcess 'worker' $python) { throw 'Consommateur déjà actif.' }
    $secret = Import-Clixml -LiteralPath $tokenFile
    if ($secret -isnot [securestring]) { throw 'Format du coffre machine inattendu.' }
    $token = [Net.NetworkCredential]::new('', $secret).Password
    $run = [guid]::NewGuid().ToString('N')
    $state = Join-Path $runtime "worker-$run.status.json"
    $stop = Join-Path $runtime "worker-$run.stop"
    $arguments = @($adapter,$client,$config,'--endpoint',$endpoint,'--state',$state,'--stop',$stop,'--log',$workLog)
    if ($Single) { $arguments += '--once' }
    $start = [Diagnostics.ProcessStartInfo]::new($python)
    $start.WorkingDirectory = $KitRoot
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    foreach ($argument in $arguments) { $start.ArgumentList.Add($argument) }
    $process = $null
    try {
        $process = [Diagnostics.Process]::Start($start)
        try { Save-Process 'worker' $process $run }
        catch {
            # The consumer has no credential yet and cannot have claimed work.
            $process.StandardInput.Close()
            if (-not $process.WaitForExit(5000)) { $process.Kill(); [void]$process.WaitForExit(15000) }
            throw 'WORKER_IDENTITY_UNAVAILABLE'
        }
        $process.StandardInput.WriteLine($token)
    } finally {
        $token = $null
        $secret.Dispose()
        if ($process) { $process.StandardInput.Close() }
    }
    if ($Single) {
        if (-not $process.WaitForExit(130000)) { throw 'Travail encore en cours.' }
        $result = $process.StandardOutput.ReadToEnd().Trim()
        if ($process.ExitCode -ne 0) { throw "Lecture de file en échec : $result" }
        return $result
    }
    $launchedAt = [datetime]::UtcNow.AddSeconds(-1)
    $deadline = [datetime]::UtcNow.AddSeconds(15)
    while (-not $process.HasExited -and [datetime]::UtcNow -lt $deadline) {
        $signal = Read-Json $state
        try {
            $observed = [DateTimeOffset]::Parse(
                [string]$signal.observedAt,
                [Globalization.CultureInfo]::InvariantCulture,
                [Globalization.DateTimeStyles]::RoundtripKind
            ).UtcDateTime
            if ($signal.schema -eq 1 -and $signal.state -in @('ready','degraded') -and
                $observed -ge $launchedAt) { return $process.Id }
        } catch {}
        Start-Sleep -Milliseconds 250
    }
    throw "Le consommateur n'est pas devenu prêt."
}

function Get-WorkerSignal([pscustomobject] $OwnedWorker) {
    $state = Read-Json (Join-Path $runtime "worker-$($OwnedWorker.Run).status.json")
    if (-not $state -or $state.schema -ne 1 -or $state.state -notin @('ready','degraded')) {
        return [pscustomobject]@{ State = 'stale'; Code = 'WORKER_SIGNAL_MISSING'; Status = '' }
    }
    try {
        $observed = [DateTimeOffset]::Parse(
            [string]$state.observedAt,
            [Globalization.CultureInfo]::InvariantCulture,
            [Globalization.DateTimeStyles]::RoundtripKind
        ).UtcDateTime
    } catch {
        return [pscustomobject]@{ State = 'stale'; Code = 'WORKER_SIGNAL_INVALID'; Status = '' }
    }
    if ($observed -lt [datetime]::UtcNow.AddSeconds(-$WorkerSignalTimeoutSeconds)) {
        return [pscustomobject]@{ State = 'stale'; Code = 'WORKER_SIGNAL_STALE'; Status = [string]$state.status }
    }
    if ($state.state -eq 'ready') {
        return [pscustomobject]@{ State = 'ready'; Code = 'READY'; Status = [string]$state.status }
    }
    $status = ([string]$state.status -replace '[^A-Za-z0-9_.-]','_').ToUpperInvariant()
    return [pscustomobject]@{ State = 'degraded'; Code = "WORKER_$status"; Status = [string]$state.status }
}

function Stop-Worker {
    $python = Get-Python
    $owned = Get-OwnedProcess 'worker' $python
    if (-not $owned) { return }
    Set-Content -LiteralPath (Join-Path $runtime "worker-$($owned.Run).stop") -Value stop -Encoding ascii
    if (-not $owned.Process.WaitForExit(130000)) {
        throw 'Un document est encore en cours. Relancez Stop après sa fin.'
    }
}

function Stop-Clam {
    $owned = Get-OwnedProcess 'clamd' $engine
    if (-not $owned) { return $false }
    $forced = $false
    $tcp = $null
    try {
        $listener = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
        if ($listener.Count -ne 1 -or $listener[0].OwningProcess -ne $owned.Process.Id -or
            $listener[0].LocalAddress -ne '127.0.0.1' -or $owned.Process.HasExited) {
            throw 'CLAMD_LISTENER_NOT_OWNED'
        }
        $tcp = [Net.Sockets.TcpClient]::new()
        $tcp.Connect('127.0.0.1', $port)
        if ($owned.Process.HasExited) { throw 'CLAMD_EXITED' }
        $bytes = [Text.Encoding]::ASCII.GetBytes("SHUTDOWN`n")
        $tcp.GetStream().Write($bytes, 0, $bytes.Length)
    } catch { $forced = $true }
    finally { if ($tcp) { $tcp.Dispose() } }
    if (-not $owned.Process.WaitForExit(15000)) {
        $forced = $true
        $owned.Process.Kill()
        if (-not $owned.Process.WaitForExit(15000)) { throw 'ClamAV reste actif.' }
    }
    return $forced
}

function Stop-Stack {
    Stop-Worker
    return Stop-Clam
}

function Run-Supervisor {
    if (-not $releaseAllowed) { throw 'La référence exacte de production doit accompagner ce démarrage.' }
    Assert-Dependencies
    $created = $false
    $mutex = [Threading.Mutex]::new($false, $supervisorMutexName, [ref]$created)
    $mutexOwned = $false
    try {
        $mutexOwned = $mutex.WaitOne(0)
    } catch [Threading.AbandonedMutexException] {
        # Windows transfers an abandoned mutex to the next waiter by throwing.
        # Owning it here is the expected recovery path after a hard crash.
        $mutexOwned = $true
    }
    if (-not $mutexOwned) { $mutex.Dispose(); throw 'Un superviseur est déjà actif.' }
    $env:PLAN_MEASUREMENTS_PRODUCTION_RELEASE = if ($Profile -eq 'Production') { $reference } else { $null }
    $failureCount = 0
    $nextUpdateAttempt = [datetime]::MinValue
    $signatureUpdateFailed = $false
    $activeProblemCode = ''
    $lastAlertAt = [datetime]::MinValue
    try {
        # A logon task invokes RunSupervisor directly. Only the mutex owner
        # can publish its PID, including when two launchers race at logon.
        Save-Process 'supervisor' (Get-Process -Id $PID) ([guid]::NewGuid().ToString('N'))
        Set-ScannerStatus starting STARTING
        while (-not (Test-Path -LiteralPath $stopRequest)) {
            try {
                $restartCode = if ($signatureUpdateFailed) { 'STARTING_WITH_PREVIOUS_SIGNATURES' } else { $null }
                $today = [datetime]::UtcNow.ToString('yyyy-MM-dd')
                $needsUpdate = (Test-Path -LiteralPath $updateRequest) -or
                    -not (Test-Path -LiteralPath $updateStamp) -or
                    (Get-Content -Raw -LiteralPath $updateStamp).Trim() -ne $today
                if ($needsUpdate -and [datetime]::UtcNow -ge $nextUpdateAttempt) {
                    Set-ScannerStatus updating SIGNATURE_UPDATE_RUNNING
                    [void](Stop-Stack)
                    if (Test-Path -LiteralPath $stopRequest) { break }
                    Update-Signatures
                    Remove-Item -LiteralPath $updateRequest -Force -ErrorAction SilentlyContinue
                    $nextUpdateAttempt = [datetime]::MinValue
                    $signatureUpdateFailed = $false
                    $restartCode = 'STARTING_AFTER_SIGNATURE_UPDATE'
                }
                if (Test-Path -LiteralPath $stopRequest) { break }
                if ($restartCode) { Set-ScannerStatus starting $restartCode }
                $signature = Start-Clam
                if (Test-Path -LiteralPath $stopRequest) { break }
                $worker = Get-OwnedProcess 'worker' (Get-Python)
                if (-not $worker) { [void](Start-DocumentWorker) }
                if (Test-Path -LiteralPath $stopRequest) { break }
                $stableSince = [datetime]::UtcNow
                do {
                    if (Test-Path -LiteralPath $stopRequest) { break }
                    if ((Test-Path -LiteralPath $updateRequest) -and
                        [datetime]::UtcNow -ge $nextUpdateAttempt) { break }
                    $stamp = if (Test-Path -LiteralPath $updateStamp) { (Get-Content -Raw -LiteralPath $updateStamp).Trim() } else { '' }
                    if ($stamp -ne [datetime]::UtcNow.ToString('yyyy-MM-dd') -and
                        [datetime]::UtcNow -ge $nextUpdateAttempt) { break }
                    if (-not (Get-OwnedProcess 'clamd' $engine)) { throw 'CLAMD_EXITED' }
                    $worker = Get-OwnedProcess 'worker' (Get-Python)
                    if (-not $worker) { throw 'WORKER_EXITED' }
                    $workerSignal = Get-WorkerSignal $worker
                    if ($workerSignal.State -eq 'stale') { throw $workerSignal.Code }
                    if ($workerSignal.State -eq 'degraded') {
                        Set-ScannerStatus degraded $workerSignal.Code @{
                            signature = $signature; pollStatus = $workerSignal.Status
                        }
                        $now = [datetime]::UtcNow
                        if ($activeProblemCode -cne $workerSignal.Code -or
                            $now -ge $lastAlertAt.AddMinutes(30)) {
                            Notify-LocalProblem $workerSignal.Code
                            $lastAlertAt = $now
                        }
                        $activeProblemCode = $workerSignal.Code
                    } elseif ($signatureUpdateFailed) {
                        Set-ScannerStatus degraded SIGNATURE_UPDATE_RETRY_PENDING @{ signature = $signature }
                    } else {
                        Set-ScannerStatus running READY @{ signature = $signature; pollStatus = $workerSignal.Status }
                        $activeProblemCode = ''
                    }
                    if ($failureCount -gt 0 -and [datetime]::UtcNow -ge $stableSince.AddMinutes(5)) {
                        $failureCount = 0
                    }
                    Start-Sleep -Seconds 2
                } while ($true)
            } catch {
                $failureCount += 1
                $sanitized = $_.Exception.Message -replace '[^A-Za-z0-9_.-]','_'
                $code = $sanitized.Substring(0, [Math]::Min(80, $sanitized.Length))
                if ($_.Exception.Message -like 'FreshClam*') {
                    $signatureUpdateFailed = $true
                    $nextUpdateAttempt = [datetime]::UtcNow.AddMinutes(30)
                } else {
                    # A process crash must not postpone an explicit signature
                    # update. Only FreshClam failures use the 30-minute gate.
                    $nextUpdateAttempt = [datetime]::MinValue
                }
                try { [void](Stop-Stack) } catch { $code = 'STOP_FAILED' }
                Set-ScannerStatus degraded $code @{ failures = $failureCount }
                $now = [datetime]::UtcNow
                if ($activeProblemCode -cne $code -or $now -ge $lastAlertAt.AddMinutes(30)) {
                    Notify-LocalProblem $code
                    $lastAlertAt = $now
                }
                $activeProblemCode = $code
                $delay = [Math]::Min(300, [Math]::Pow(2, [Math]::Min($failureCount, 8)))
                $deadline = [datetime]::UtcNow.AddSeconds($delay)
                while ([datetime]::UtcNow -lt $deadline -and -not (Test-Path -LiteralPath $stopRequest)) {
                    Start-Sleep -Seconds 1
                }
            }
        }
        $forced = Stop-Stack
        Set-ScannerStatus stopped $(if ($forced) { 'STOPPED_FORCED_CLAMD' } else { 'STOPPED_CLEAN' })
    } finally {
        Remove-Item -LiteralPath $stopRequest -Force -ErrorAction SilentlyContinue
        if ($mutexOwned) { try { $mutex.ReleaseMutex() } catch {} }
        $mutex.Dispose()
    }
}

function Get-Supervisor {
    $record = Read-Json (Join-Path $runtime 'supervisor.json')
    $pwsh = (Get-Process -Id $PID).Path
    if (-not $record) { return $null }
    $process = Get-Process -Id $record.Id -ErrorAction SilentlyContinue
    if ($process -and -not $process.HasExited -and $process.Path -ceq $pwsh -and
        [string]$process.StartTime.ToUniversalTime().Ticks -ceq [string]$record.StartTicks) { return $process }
    return $null
}

function Test-AutostartInstalled {
    $taskLibrary = Join-Path $PSScriptRoot 'TaskScheduler.ps1'
    if (-not (Test-Path -LiteralPath $taskLibrary -PathType Leaf)) { throw 'TASK_STATE_LIBRARY_MISSING' }
    . $taskLibrary
    $fixture = ''
    if ($Profile -eq 'Qualification' -and $env:DEVISIA_SCANNER_SCHEDULER_FIXTURE -ceq 'offline-test-v1') {
        $fixture = [string]$env:DEVISIA_SCANNER_SCHEDULER_FIXTURE_PATH
    }
    $state = Get-ScannerTaskState -TaskName "Devisia-Scanner-$Profile" -FixturePath $fixture
    # Keep the public script contract deterministic without masking scheduler failures.
    $global:LASTEXITCODE = 0
    return $state.State -eq 'present'
}

if ($Action -eq 'TestNotification') {
    if ($Profile -ne 'Qualification') { throw 'Test réservé au profil Qualification.' }
    if ($NoPopup) { return 'notice_suppressed' }
    $response = Send-ScannerNotice -TestOnly
    if ($response -notin 1,32000) { throw 'Notification Windows non confirmée.' }
    return "notice_delivered $response"
}

if ($Action -eq 'Plan') {
    if ($Profile -eq 'Production') {
        [pscustomobject]@{
            Profile=$Profile; ProjectRef=$reference; Endpoint=$endpoint
            OrganizationConfigured=($organization -match '^[0-9a-f-]{36}$')
            Port=$port; TokenConfigured=(Test-Path -LiteralPath $tokenFile -PathType Leaf)
            InstallsNothing=$true
        }
    } else {
        [pscustomobject]@{
            Profile=$Profile; ProjectRef=$reference; Endpoint=$endpoint; Organization=$organization
            Port=$port; TokenFile=$tokenFile; KitRoot=$KitRoot; InstallsNothing=$true
        }
    }
    return
}

New-Item -ItemType Directory -Path $runtime -Force | Out-Null

switch ($Action) {
    'Preflight' {
        if (-not $releaseAllowed) { throw 'La référence exacte de production est requise dans le précontrôle.' }
        Assert-Dependencies
        [pscustomobject]@{
            Profile = $Profile
            ProjectRef = $reference
            Loopback = "127.0.0.1:$port"
            OrganizationConfigured = $true
            TokenConfigured = $true
            AutostartInstalled = (Test-AutostartInstalled)
            NetworkContact = $false
            ProcessStarted = $false
        }
    }
    'PrepareAutostart' {
        if (-not $releaseAllowed) { throw 'La référence exacte de production est requise dans la préparation.' }
        if ($Profile -eq 'Production') { Assert-Dependencies }
        $pwsh = (Get-Process -Id $PID).Path
        $script = [Security.SecurityElement]::Escape($PSCommandPath)
        $command = [Security.SecurityElement]::Escape($pwsh)
        $argument = "-NoProfile -NonInteractive -WindowStyle Hidden -File `"$PSCommandPath`" -Action RunSupervisor -Profile $Profile -KitRoot `"$KitRoot`" -FreshClamTimeoutSeconds $FreshClamTimeoutSeconds -WorkerSignalTimeoutSeconds $WorkerSignalTimeoutSeconds"
        if ($Profile -eq 'Production') { $argument += " -ProductionRelease $reference" }
        $argument = [Security.SecurityElement]::Escape($argument)
        $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        $xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Supervision locale du scanner Devisia ($Profile).</Description></RegistrationInfo>
  <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>$sid</UserId></LogonTrigger></Triggers>
  <Principals><Principal id="Author"><UserId>$sid</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><RestartOnFailure><Interval>PT5M</Interval><Count>3</Count></RestartOnFailure></Settings>
  <Actions Context="Author"><Exec><Command>$command</Command><Arguments>$argument</Arguments><WorkingDirectory>$([Security.SecurityElement]::Escape($KitRoot))</WorkingDirectory></Exec></Actions>
</Task>
"@
        $taskFile = Join-Path $runtime "Devisia-Scanner-$Profile.xml"
        $xml.TrimStart() | Set-Content -LiteralPath $taskFile -Encoding unicode
        Write-Output "prepared_not_installed $taskFile"
        Write-Output "Après autorisation distincte seulement : schtasks.exe /Create /TN Devisia-Scanner-$Profile /XML `"$taskFile`""
    }
    'RunSupervisor' { Run-Supervisor }
    'Start' {
        if (-not $releaseAllowed) { throw 'La référence exacte de production doit accompagner ce démarrage.' }
        Assert-Dependencies
        $existing = Get-Supervisor
        if ($existing) { Write-Output "supervisor_running $($existing.Id)"; break }
        Remove-Item -LiteralPath $stopRequest -Force -ErrorAction SilentlyContinue
        $arguments = "-NoProfile -NonInteractive -File `"$PSCommandPath`" -Action RunSupervisor -Profile $Profile -KitRoot `"$KitRoot`" -FreshClamTimeoutSeconds $FreshClamTimeoutSeconds -WorkerSignalTimeoutSeconds $WorkerSignalTimeoutSeconds"
        if ($NoPopup) { $arguments += ' -NoPopup' }
        if ($Profile -eq 'Production') { $arguments += " -ProductionRelease $reference" }
        $launchedAt = [datetime]::UtcNow
        $run = [guid]::NewGuid().ToString('N')
        $process = Start-Process -FilePath (Get-Process -Id $PID).Path -WindowStyle Hidden -PassThru `
            -ArgumentList $arguments `
            -RedirectStandardOutput (Join-Path $runtime "supervisor-$run.log") `
            -RedirectStandardError (Join-Path $runtime "supervisor-$run-error.log")
        $deadline = [datetime]::UtcNow.AddMinutes(7)
        $confirmed = $false
        do {
            $owner = Get-Supervisor
            if ($owner -and $owner.Id -ne $process.Id) {
                Write-Output "supervisor_running $($owner.Id)"
                $confirmed = $true
                break
            }
            $status = Read-Json $stateFile
            try {
                $observedAt = if ($status.observedAt -is [datetime]) {
                    $status.observedAt.ToUniversalTime()
                } else {
                    [DateTimeOffset]::Parse(
                        [string]$status.observedAt,
                        [Globalization.CultureInfo]::InvariantCulture,
                        [Globalization.DateTimeStyles]::RoundtripKind
                    ).UtcDateTime
                }
                $confirmed = $owner -and $status.state -in @('running','degraded') -and $observedAt -ge $launchedAt
            } catch { $confirmed = $false }
            if ($confirmed) {
                if ($status.state -eq 'running') { Write-Output "supervisor_started $($process.Id)" }
                else { Write-Output "supervisor_started_degraded $($process.Id) $($status.code)" }
                break
            }
            if ($process.HasExited) { throw 'Le superviseur a quitté pendant le démarrage.' }
            Start-Sleep -Seconds 1
        } while ([datetime]::UtcNow -lt $deadline)
        if (-not $confirmed) { throw 'Le scanner ne confirme pas son démarrage.' }
    }
    'Status' {
        $supervisor = Get-Supervisor
        if ($supervisor) { Write-Output "supervisor_running $($supervisor.Id)" } else { Write-Output 'supervisor_stopped' }
        if (Test-AutostartInstalled) { Write-Output 'autostart_installed' } else { Write-Output 'autostart_not_installed' }
        $status = Read-Json $stateFile
        if ($status) {
            if ($Profile -eq 'Production') {
                [pscustomobject]@{
                    schema = $status.schema
                    profile = $status.profile
                    projectRef = $status.projectRef
                    state = $status.state
                    code = $status.code
                    observedAt = $status.observedAt
                    signature = $status.signature
                    pollStatus = $status.pollStatus
                } | ConvertTo-Json -Depth 2
            } else {
                $status | ConvertTo-Json -Depth 4
            }
        }
        $health = Get-ReadyClam
        if ($health) { Write-Output "clamd_ready 127.0.0.1:$port $health" } else { Write-Output 'clamd_unavailable' }
        $python = Get-Command python -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($python -and (Get-OwnedProcess 'worker' $python.Source)) { Write-Output 'worker_running' } else { Write-Output 'worker_stopped' }
        if ($Profile -eq 'Production') {
            if (Test-Path -LiteralPath $workLog -PathType Leaf) { Write-Output 'worker_log_present' }
        } elseif (Test-Path -LiteralPath $workLog) {
            Get-Content -LiteralPath $workLog -Tail 8
        }
    }
    'Update' {
        Assert-Dependencies
        if (Get-Supervisor) {
            Set-Content -LiteralPath $updateRequest -Value update -Encoding ascii
            Write-Output 'update_requested'
        } else {
            Update-Signatures
            Write-Output 'signatures_updated'
        }
    }
    'Once' {
        if (-not $releaseAllowed) { throw 'La référence exacte de production doit accompagner cette lecture.' }
        Assert-Dependencies
        if (Get-Supervisor) { throw 'Arrêtez le superviseur avant Once.' }
        $env:PLAN_MEASUREMENTS_PRODUCTION_RELEASE = if ($Profile -eq 'Production') { $reference } else { $null }
        $signature = Start-Clam
        try { Write-Output $signature; Write-Output (Start-DocumentWorker -Single) }
        finally { [void](Stop-Clam) }
    }
    'Stop' {
        $supervisor = Get-Supervisor
        if ($supervisor) {
            Set-Content -LiteralPath $stopRequest -Value stop -Encoding ascii
            if (-not $supervisor.WaitForExit(160000)) { throw 'Le superviseur attend encore la fin du document actif.' }
            Write-Output 'supervisor_stopped'
        } else {
            $forced = Stop-Stack
            Set-ScannerStatus stopped $(if ($forced) { 'STOPPED_FORCED_CLAMD' } else { 'STOPPED_CLEAN' })
            Write-Output 'worker_stopped clamd_stopped'
        }
    }
}
