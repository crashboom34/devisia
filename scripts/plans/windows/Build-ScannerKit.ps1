[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[0-9a-f]{40}$')]
    [string] $ApprovedSourceSha,
    [Parameter(Mandatory)]
    [string] $DestinationRoot,
    [Parameter(Mandatory)]
    [string] $QualifiedKitRoot,
    [Parameter(Mandatory)]
    [string] $ProductionOrganizationFile,
    [Parameter(Mandatory)]
    [string] $ProductionTokenFile,
    [Parameter(Mandatory)]
    [string] $VendorManifest
)

$ErrorActionPreference = 'Stop'
$destination = [IO.Path]::GetFullPath($DestinationRoot)
$qualified = [IO.Path]::GetFullPath($QualifiedKitRoot)
$repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$productionRef = 'fwuwzoxanrmsobwfnbxe'
$runtime = Join-Path $destination 'runtime/Production'
$signatures = Join-Path $runtime 'signatures'
$vendorName = 'clamav-1.5.5.win.x64'
$certificateRelative = 'certs/clamav.crt'
$certificateSha256 = '60200E4B4B1B1B7257BB4550487AEB142034341F3300A8526E77A3134A940E9D'
$certificateBytes = 1976
$certificateDirectory = Join-Path $destination "$vendorName/certs"

function Invoke-GitText([string[]] $Arguments) {
    $result = & git -C $repository @Arguments 2>&1
    if ($LASTEXITCODE -ne 0) { throw "GIT_COMMAND_FAILED:$($Arguments[0])" }
    return @($result)
}

function Export-GitBlob([string] $RelativePath, [string] $Destination) {
    $blob = [string](Invoke-GitText @('rev-parse',"$ApprovedSourceSha`:$RelativePath") | Select-Object -First 1)
    $blob = $blob.Trim()
    $start = [Diagnostics.ProcessStartInfo]::new('git')
    $start.WorkingDirectory = $repository
    $start.UseShellExecute = $false
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    foreach ($argument in @('cat-file','blob',"$ApprovedSourceSha`:$RelativePath")) { $start.ArgumentList.Add($argument) }
    $process = [Diagnostics.Process]::Start($start)
    try {
        $stream = [IO.File]::Open($Destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try { $process.StandardOutput.BaseStream.CopyTo($stream) } finally { $stream.Dispose() }
        $errorText = $process.StandardError.ReadToEnd()
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) { Remove-Item -LiteralPath $Destination -Force; throw "GIT_BLOB_EXPORT_FAILED:${RelativePath}:$errorText" }
    } finally { $process.Dispose() }
    $copiedBlob = (& git -C $repository hash-object --no-filters -- $Destination).Trim()
    if ($LASTEXITCODE -ne 0 -or $copiedBlob -cne $blob) { throw "GIT_BLOB_COPY_MISMATCH:$RelativePath" }
}

function Assert-OfficialCertificateDirectory([string] $Directory) {
    if (-not (Test-Path -LiteralPath $Directory -PathType Container)) {
        throw 'CLAMAV_CERTIFICATE_DIRECTORY_MISSING'
    }
    $directoryItem = Get-Item -LiteralPath $Directory -Force
    if ($directoryItem.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'CLAMAV_CERTIFICATE_DIRECTORY_LINK_REFUSED'
    }
    $items = @(Get-ChildItem -LiteralPath $Directory -Force)
    if ($items.Count -ne 1 -or $items[0].Name -cne 'clamav.crt' -or $items[0].PSIsContainer -or
        ($items[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'CLAMAV_CERTIFICATE_INVENTORY_REFUSED'
    }
    if ($items[0].Length -ne $certificateBytes -or
        (Get-FileHash -LiteralPath $items[0].FullName -Algorithm SHA256).Hash -cne $certificateSha256) {
        throw 'CLAMAV_CERTIFICATE_PIN_MISMATCH'
    }
    return $items[0].FullName
}

$head = [string](Invoke-GitText @('rev-parse','HEAD') | Select-Object -First 1)
$head = $head.Trim()
if ($head -cne $ApprovedSourceSha) { throw 'APPROVED_SOURCE_SHA_MISMATCH' }
[void](Invoke-GitText @('cat-file','-e',"$ApprovedSourceSha`^{commit}"))
$dirty = @(Invoke-GitText @('status','--porcelain=v1','--untracked-files=all'))
if ($dirty.Count -ne 0 -and ($dirty -join '').Length -ne 0) { throw 'SOURCE_TREE_DIRTY' }
if ($destination.StartsWith($repository + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) {
    throw 'DESTINATION_INSIDE_REPOSITORY_REFUSED'
}

if (-not (Test-Path -LiteralPath $qualified -PathType Container)) { throw 'Kit qualifié source absent.' }
if (-not (Test-Path -LiteralPath $VendorManifest -PathType Leaf)) { throw 'Manifeste éditeur historique absent.' }
if (-not (Test-Path -LiteralPath $ProductionOrganizationFile -PathType Leaf)) { throw 'Identité entreprise existante absente.' }
if (-not (Test-Path -LiteralPath $ProductionTokenFile -PathType Leaf)) { throw 'Coffre DPAPI de production existant absent.' }
if (Test-Path -LiteralPath $destination) {
    $item = Get-Item -LiteralPath $destination
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Destination refusée.'
    }
    if (@(Get-ChildItem -LiteralPath $destination -Force).Count -ne 0) {
        throw 'La destination doit être vide ; aucun écrasement automatique.'
    }
} else {
    [void](New-Item -ItemType Directory -Path $destination)
}

$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
$owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
$acl.SetOwner($owner)
foreach ($identity in @(
    $owner,
    [Security.Principal.SecurityIdentifier]::new('S-1-5-18'),
    [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
)) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
        $identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
}
Set-Acl -LiteralPath $destination -AclObject $acl
$confirmedAcl = Get-Acl -LiteralPath $destination
if (-not $confirmedAcl.AreAccessRulesProtected) { throw 'DESTINATION_ACL_NOT_PROTECTED' }

foreach ($folder in @(
    (Join-Path $destination $vendorName),
    $certificateDirectory,
    (Join-Path $destination 'worker-modules'),
    $runtime,
    $signatures,
    (Join-Path $destination 'docs'),
    (Join-Path $destination 'evidence')
)) { [void](New-Item -ItemType Directory -Path $folder -Force) }

$vendorReceipt = Get-Content -Raw -LiteralPath $VendorManifest | ConvertFrom-Json
if ($vendorReceipt.ArchiveSha256 -cne '90169F5E551010BFBD0208B50D9B2FA8988EF396CCCBD46B0CC8CAE03E22A4A4' -or
    $vendorReceipt.Binaries.Count -ne 32) { throw 'Inventaire ClamAV historique inattendu.' }
foreach ($entry in $vendorReceipt.Binaries) {
    if ($entry.File -notmatch '^[A-Za-z0-9._+-]+\.(dll|exe)$') { throw 'Nom de binaire ClamAV refusé.' }
    $sourceBinary = Join-Path $qualified "$vendorName/$($entry.File)"
    if ((Get-FileHash -LiteralPath $sourceBinary -Algorithm SHA256).Hash -cne $entry.SHA256) {
        throw "Empreinte ClamAV historique différente : $($entry.File)"
    }
}
foreach ($entry in $vendorReceipt.Binaries) {
    Copy-Item -LiteralPath (Join-Path $qualified "$vendorName/$($entry.File)") -Destination (Join-Path $destination $vendorName)
    $copiedBinary = Join-Path $destination "$vendorName/$($entry.File)"
    if ((Get-FileHash -LiteralPath $copiedBinary -Algorithm SHA256).Hash -cne $entry.SHA256) {
        throw "Copie ClamAV différente : $($entry.File)"
    }
}
$copying = Join-Path $qualified "$vendorName/COPYING.txt"
if ((Get-FileHash -LiteralPath $copying -Algorithm SHA256).Hash -cne '0C4FD2FA9733FC9122503797648710851E4EE6D9E4969DD33FCBD8C63CD2F584') {
    throw 'CLAMAV_LICENSE_MISMATCH'
}
Copy-Item -LiteralPath $copying -Destination (Join-Path $destination $vendorName)
$qualifiedCertificateDirectory = Join-Path $qualified "$vendorName/certs"
$sourceCertificate = Assert-OfficialCertificateDirectory $qualifiedCertificateDirectory
Copy-Item -LiteralPath $sourceCertificate -Destination $certificateDirectory
[void](Assert-OfficialCertificateDirectory $certificateDirectory)
$signaturePins = [ordered]@{
    'main.cvd'='0B2182D229F46981EC8F535382222F7C9DFDD656B250AD47988B910A8D302365'
    'daily.cld'='0BBF2C2AF92D264D42728AD36BEC40E68289A2413DB99D3E71F33CFC53B8C29C'
    'bytecode.cvd'='6D4AA01F219E988060FC419F495D07F27E0CDF1A2CCCC065971DA922C76F7FFB'
    'main-63.cvd.sign'='C030A2235E0AC8B53F95BC6F79563C2B3DDFDCF4FD1D722634578A79530898E2'
    'bytecode-339.cvd.sign'='94EB76EFF8CF3AB90EC3A67992727E84F9BE257F294D72504228E89FA566592F'
    'freshclam.dat'='F37CEF5C0F4C0BE1EB5943E0149AF7CE7D875E262569FDDA361E5F4B75DB2F7B'
}
foreach ($file in $signaturePins.Keys) {
    $sourceSignature = Join-Path $qualified "runtime/Qualification/signatures/$file"
    if ((Get-FileHash -LiteralPath $sourceSignature -Algorithm SHA256).Hash -cne $signaturePins[$file]) { throw "SIGNATURE_PIN_MISMATCH:$file" }
    Copy-Item -LiteralPath $sourceSignature -Destination $signatures
    if ((Get-FileHash -LiteralPath (Join-Path $signatures $file) -Algorithm SHA256).Hash -cne $signaturePins[$file]) { throw "SIGNATURE_COPY_MISMATCH:$file" }
}
$gitFiles = [ordered]@{
    'scripts/plans/windows/Scanner-Documents.ps1'='Scanner-Documents.ps1'
    'scripts/plans/windows/Manage-ScannerAutostart.ps1'='Manage-ScannerAutostart.ps1'
    'scripts/plans/windows/TaskScheduler.ps1'='TaskScheduler.ps1'
    'scripts/plans/windows/worker-portable.py'='worker-portable.py'
    'scripts/plans/clamd_scanner.py'='worker-modules/clamd_scanner.py'
    'scripts/plans/scan_queue_worker.py'='worker-modules/scan_queue_worker.py'
    'scripts/plans/scan_worker.py'='worker-modules/scan_worker.py'
    'docs/operations/DEVISIA_V138_SCANNER.md'='docs/DEVISIA_V138_SCANNER.md'
}
foreach ($sourcePath in $gitFiles.Keys) { Export-GitBlob $sourcePath (Join-Path $destination $gitFiles[$sourcePath]) }

# Establish the system and destination gates before creating or reading any
# Production profile configuration.
$taskLibrary = Join-Path $destination 'TaskScheduler.ps1'
. $taskLibrary
$taskState = Get-ScannerTaskState -TaskName 'Devisia-Scanner-Production'
$services = @(Get-Service -Name 'Devisia-Scanner*' -ErrorAction SilentlyContinue)
$listeners = @(Get-NetTCPConnection -State Listen -LocalPort 23313 -ErrorAction SilentlyContinue)
if ($taskState.State -ne 'absent' -or $services.Count -ne 0 -or $listeners.Count -ne 0) {
    throw 'Le poste contient déjà une activation permanente ou un port cible occupé.'
}
$organization = (Get-Content -Raw -LiteralPath $ProductionOrganizationFile).Trim()
if ($organization -notmatch '^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$') {
    throw 'Identité entreprise existante invalide.'
}

@(
    'Foreground yes'
    "DatabaseDirectory $signatures"
    "CVDCertsDirectory `"$certificateDirectory`""
    'OfficialDatabaseOnly yes'
    "TemporaryDirectory $runtime"
    'TCPAddr 127.0.0.1'
    'TCPSocket 23313'
    'EnableShutdownCommand yes'
    'EnableReloadCommand no'
    'EnableStatsCommand no'
    'SelfCheck 0'
    'ConcurrentDatabaseReload no'
    'MaxConnectionQueueLength 8'
    'MaxThreads 2'
    'MaxQueue 4'
    'ReadTimeout 5'
    'CommandReadTimeout 5'
    'SendBufTimeout 500'
    'StreamMaxLength 20M'
    'MaxFileSize 20M'
    'MaxScanSize 100M'
    'MaxScanTime 20000'
    'MaxRecursion 10'
    'MaxFiles 100'
    'AlertExceedsMax yes'
    'AlertEncrypted yes'
    'AlertBrokenMedia yes'
) | Set-Content -LiteralPath (Join-Path $runtime 'clamd.conf') -Encoding ascii
@(
    "DatabaseDirectory $signatures"
    "CVDCertsDirectory `"$certificateDirectory`""
    'DatabaseMirror database.clamav.net'
    'ConnectTimeout 20'
    'ReceiveTimeout 90'
    'TestDatabases yes'
    'ScriptedUpdates yes'
    "UpdateLogFile $(Join-Path $runtime 'freshclam.log')"
    'LogTime yes'
) | Set-Content -LiteralPath (Join-Path $runtime 'freshclam.conf') -Encoding ascii
[pscustomobject]@{
    projectRef = $productionRef
    organizationId = $organization
    tokenFile = [IO.Path]::GetFullPath($ProductionTokenFile)
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $runtime '.env.scanner.local') -Encoding utf8NoBOM

$scanner = Join-Path $destination 'Scanner-Documents.ps1'
$preflight = & $scanner -Action Preflight -Profile Production -ProductionRelease $productionRef -KitRoot $destination
if ($preflight.NetworkContact -ne $false -or $preflight.ProcessStarted -ne $false -or
    $preflight.Loopback -cne '127.0.0.1:23313') { throw 'Précontrôle du kit final refusé.' }
[void](& $scanner -Action PrepareAutostart -Profile Production -ProductionRelease $productionRef -KitRoot $destination)

$files = @(Get-ChildItem -LiteralPath $destination -File -Recurse -Force |
    Where-Object Name -ne 'manifest.json' |
    Sort-Object FullName |
    ForEach-Object {
        [pscustomobject]@{
            path = $_.FullName.Substring($destination.Length + 1).Replace('\','/')
            bytes = $_.Length
            sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        }
    })
$manifest = [ordered]@{
    schema = 2
    createdAt = [datetime]::UtcNow.ToString('o')
    sourceHead = $head
    approvedSourceSha = $ApprovedSourceSha
    sourceTreeDirty = $false
    sourceFilesExportedAsGitBlobs = $true
    qualifiedSource = $qualified
    profile = 'Production'
    projectRef = $productionRef
    port = 23313
    organizationConfigured = $true
    existingTokenReferenced = $true
    tokenCopied = $false
    taskInstalled = $false
    serviceInstalled = $false
    processStarted = $false
    networkContact = $false
    files = $files
}
$manifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $destination 'manifest.json') -Encoding utf8NoBOM
[void](& (Join-Path $destination 'Manage-ScannerAutostart.ps1') -Action VerifyKit -Profile Production `
    -ProductionRelease $productionRef -KitRoot $destination)
$manifest
