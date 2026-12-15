#requires -Version 7.3
<#
.SYNOPSIS
Operates the Devizia document scanner in an existing local Linux VM with Podman.
.DESCRIPTION
Use the Linux user that owns the scanner files and socket. Run opens a foreground
SSH terminal and asks for the dedicated machine credential with input masked.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory, Position = 0)]
    [ValidateSet('Seed', 'Start', 'Status', 'Update', 'Stop', 'Restart', 'Errors', 'Run')]
    [string] $Action,
    [Parameter(Mandatory)]
    [ValidatePattern('^/[^\r\n]+$')]
    [string] $LinuxRepo,
    [Parameter(Mandatory)]
    [ValidatePattern('^[a-z_][a-z0-9_-]*$')]
    [string] $VmUser,
    [Parameter(Mandatory)]
    [ValidateRange(1, 65535)]
    [int] $VmPort,
    [Parameter(Mandatory)]
    [string] $IdentityFile,
    [Parameter(Mandatory)]
    [string] $KnownHostsFile,
    [ValidatePattern('^[a-zA-Z0-9._:\[\]-]+$')]
    [string] $HostKeyAlias,
    [ValidatePattern('^/[^,:\r\n]+$')]
    [string] $LinuxState,
    [ValidatePattern('^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$')]
    [string] $Container = 'devizia-clamd',
    [ValidatePattern('^([a-zA-Z0-9._/:-]+@)?sha256:[a-f0-9]{64}$')]
    [string] $ImageDigest,
    [ValidatePattern('^/[^\r\n]+$')]
    [string] $SeedDirectory,
    [string] $Endpoint,
    # Explicit release decision: the exact production reference, never set for qualification.
    [ValidatePattern('^[a-z0-9]{20}$')]
    [string] $ProductionRelease,
    [switch] $Once,
    # Rootless Podman on OpenRC cannot apply the memory, CPU and PID limits from the
    # sshd cgroup. With this switch, container commands first move the SSH shell into
    # a new leaf of /sys/fs/cgroup/devizia-<VmUser>, a subtree delegated to the operator
    # account, and Podman must use cgroups = "split" in that account's containers.conf.
    [switch] $DelegatedCgroup
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$PSNativeCommandArgumentPassing = 'Standard'

function Quote-LinuxArgument([string] $Value) {
    "'" + $Value.Replace("'", "'\''") + "'"
}

# Prefer the Windows OpenSSH client: Git for Windows can add a second ssh.exe to PATH.
$ssh = @(Get-Command (Join-Path $env:SystemRoot 'System32\OpenSSH\ssh.exe') -CommandType Application -ErrorAction SilentlyContinue) +
    @(Get-Command ssh.exe -CommandType Application -ErrorAction SilentlyContinue) | Select-Object -First 1
if (-not $ssh) {
    throw 'OpenSSH Windows est indisponible. Utilisez un client deja present pour la VM Linux locale.'
}
foreach ($file in @($IdentityFile, $KnownHostsFile)) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
        throw 'Fichier OpenSSH introuvable. Verifiez la cle privee locale et le fichier known_hosts valide.'
    }
}
$identity = (Get-Item -LiteralPath $IdentityFile).FullName
$knownHosts = (Get-Item -LiteralPath $KnownHostsFile).FullName.Replace('\', '/')
if (-not $HostKeyAlias) {
    $HostKeyAlias = "[127.0.0.1]:$VmPort"
}

if ($Action -in @('Seed', 'Start', 'Update', 'Restart') -and -not $ImageDigest) {
    throw 'Indiquez -ImageDigest avec le SHA-256 de l image ClamAV deja verifiee dans la VM.'
}
if ($Action -eq 'Seed' -and -not $SeedDirectory) {
    throw 'Indiquez -SeedDirectory avec le chemin Linux des trois signatures CVD officielles.'
}
if ($Action -eq 'Run') {
    $endpointPattern = '\A(https://[a-z0-9]+\.supabase\.co|http://127\.0\.0\.1:[0-9]{1,5})/functions/v1/process-plan-scan-job\z'
    if ($Endpoint -cnotmatch $endpointPattern -or ($Endpoint -like 'https://fwuwzoxanrmsobwfnbxe.supabase.co/*' -and $ProductionRelease -cne 'fwuwzoxanrmsobwfnbxe')) {
        throw 'Indiquez -Endpoint avec le broker HTTPS isole exact ou le broker de recette loopback de la VM.'
    }
} elseif ($Once) {
    throw '-Once est disponible uniquement avec Run.'
}

$repo = Quote-LinuxArgument $LinuxRepo
$service = 'env DEVIZIA_CLAMD_CONTAINER=' + (Quote-LinuxArgument $Container)
$socket = '"$HOME/.local/state/devizia-clamd/run/clamd.sock"'
if ($LinuxState) {
    $service += ' DEVIZIA_CLAMD_STATE=' + (Quote-LinuxArgument $LinuxState)
    $socket = Quote-LinuxArgument ($LinuxState + '/run/clamd.sock')
}
if ($ImageDigest) {
    $service += ' DEVIZIA_CLAMD_IMAGE=' + (Quote-LinuxArgument $ImageDigest)
}
$service += ' sh scripts/plans/clamd_service.sh ' + $Action.ToLowerInvariant()
$worker = 'python3 scripts/plans/scan_queue_worker.py'
if ($ProductionRelease) {
    $worker = 'env PLAN_MEASUREMENTS_PRODUCTION_RELEASE=' + (Quote-LinuxArgument $ProductionRelease) + ' ' + $worker
}

$tty = '-T'
switch ($Action) {
    'Seed' { $command = $service + ' ' + (Quote-LinuxArgument $SeedDirectory) }
    'Status' { $command = "$worker --status && $service" }
    'Errors' { $command = "$worker --errors && $service" }
    'Run' {
        $tty = '-tt'
        $command = "exec $worker --socket $socket --endpoint " + (Quote-LinuxArgument $Endpoint) + ' --prompt-token'
        if ($Once) { $command += ' --once' }
        Write-Host 'Saisissez le secret machine a l invite masquee. Ctrl+C arrete le worker.'
    }
    default { $command = $service }
}
if ($DelegatedCgroup -and $Action -in @('Seed', 'Start', 'Update', 'Restart')) {
    # Podman splits the caller's cgroup and enables controllers on it, so each call
    # enters a fresh leaf. Moving out of the sshd cgroup still needs sudo.
    $command = 'g=/sys/fs/cgroup/devizia-' + $VmUser + '/op-$$ && mkdir -p "$g" && echo $$ | sudo -n tee "$g/cgroup.procs" >/dev/null && ' + $command
}

$sshOptions = @(
    '-F', 'none', $tty, '-e', 'none', '-p', "$VmPort", '-i', $identity,
    '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=yes', '-o', 'GlobalKnownHostsFile=none',
    '-o', ('UserKnownHostsFile="' + $knownHosts + '"'), '-o', "HostKeyAlias=$HostKeyAlias",
    '-o', 'ClearAllForwardings=yes', '-o', 'ConnectTimeout=8',
    '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=3'
)
& $ssh.Source @sshOptions "$VmUser@127.0.0.1" "cd -- $repo && $command"
$exitCode = $LASTEXITCODE
if ($exitCode -eq 255) {
    Write-Error -ErrorAction Continue 'VM Linux inaccessible ou identite SSH refusee. Verifiez son etat, le port local et la cle connue.'
} elseif ($exitCode -ne 0) {
    Write-Error -ErrorAction Continue 'Commande indisponible. Consultez Status puis Errors pour distinguer moteur, worker et broker.'
} elseif ($Action -in @('Start', 'Restart')) {
    Write-Host 'ClamAV demarre. Utilisez Status pour confirmer que les signatures sont chargees, puis Run pour traiter la file.'
} elseif ($Action -eq 'Stop') {
    Write-Host 'ClamAV arrete. Quittez la session Run avec Ctrl+C pour arreter aussi le worker.'
}
exit $exitCode
