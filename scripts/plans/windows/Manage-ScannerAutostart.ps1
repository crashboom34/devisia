[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [ValidateSet('Plan','VerifyKit','Status','Install','Uninstall')][string] $Action = 'Status',
    [ValidateSet('Qualification','Production')][string] $Profile = 'Production',
    [string] $ProductionRelease,
    [string] $KitRoot = $PSScriptRoot,
    [string] $Authorization = '',
    [string] $SchedulerFixture = ''
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3
$KitRoot = [IO.Path]::GetFullPath($KitRoot)
$scanner = Join-Path $KitRoot 'Scanner-Documents.ps1'
$taskLibrary = Join-Path $KitRoot 'TaskScheduler.ps1'
$manifestFile = Join-Path $KitRoot 'manifest.json'
$reference = if ($Profile -eq 'Production') { 'fwuwzoxanrmsobwfnbxe' } else { 'vibvekzkhadsiabfvhkp' }
$taskName = "Devisia-Scanner-$Profile"
$taskFile = Join-Path $KitRoot "runtime/$Profile/$taskName.xml"
$scheduler = Join-Path $env:SystemRoot 'System32\schtasks.exe'
$installAuthorization = "INSTALL:${taskName}:$reference"
$uninstallAuthorization = "UNINSTALL:${taskName}:$reference"
$certificateRelative = 'clamav-1.5.5.win.x64/certs/clamav.crt'
$certificateSha256 = '60200e4b4b1b1b7257bb4550487aeb142034341f3300a8526e77a3134a940e9d'
$certificateBytes = 1976

foreach ($dependency in $scanner,$taskLibrary) {
    if (-not (Test-Path -LiteralPath $dependency -PathType Leaf)) { throw "KIT_DEPENDENCY_MISSING:$([IO.Path]::GetFileName($dependency))" }
}
. $taskLibrary
if ($Profile -eq 'Production' -and $ProductionRelease -cne $reference) { throw 'La référence exacte de production est requise.' }
if ($SchedulerFixture) {
    if ($env:DEVISIA_SCANNER_SCHEDULER_FIXTURE -cne 'offline-test-v1') { throw 'TASK_FIXTURE_REFUSED' }
    if ($Profile -eq 'Production' -and -not $WhatIfPreference) { throw 'TASK_FIXTURE_PRODUCTION_REQUIRES_WHATIF' }
    if ($Action -in 'Install','Uninstall' -and -not $WhatIfPreference) { throw 'TASK_FIXTURE_MUTATION_REFUSED' }
}

function Invoke-Scanner([string] $ScannerAction) {
    if ($Profile -eq 'Production') { return @(& $scanner -Action $ScannerAction -Profile $Profile -KitRoot $KitRoot -ProductionRelease $reference) }
    return @(& $scanner -Action $ScannerAction -Profile $Profile -KitRoot $KitRoot)
}
function Get-TaskState { return Get-ScannerTaskState -TaskName $taskName -FixturePath $SchedulerFixture }

function Get-TaskIdentity([string] $XmlText) {
    [xml]$xml = $XmlText
    $ns = [Xml.XmlNamespaceManager]::new($xml.NameTable)
    $ns.AddNamespace('t','http://schemas.microsoft.com/windows/2004/02/mit/task')
    $principals = @($xml.SelectNodes('/t:Task/t:Principals/t:Principal',$ns))
    $triggers = @($xml.SelectNodes('/t:Task/t:Triggers/*',$ns))
    $actions = @($xml.SelectNodes('/t:Task/t:Actions/*',$ns))
    if ($principals.Count -ne 1 -or $triggers.Count -ne 1 -or $actions.Count -ne 1 -or
        $triggers[0].LocalName -cne 'LogonTrigger' -or $actions[0].LocalName -cne 'Exec') { throw 'TASK_IDENTITY_MISMATCH:cardinality' }
    $principal = $principals[0]; $trigger = $triggers[0]; $action = $actions[0]
    $principalFields = @(($principal.ChildNodes | Where-Object NodeType -eq Element).LocalName | Sort-Object)
    $triggerFields = @(($trigger.ChildNodes | Where-Object NodeType -eq Element).LocalName | Sort-Object)
    $actionFields = @(($action.ChildNodes | Where-Object NodeType -eq Element).LocalName | Sort-Object)
    if (($principalFields -join ',') -cne 'LogonType,RunLevel,UserId' -or
        ($triggerFields -join ',') -cne 'Enabled,UserId' -or
        ($actionFields -join ',') -cne 'Arguments,Command,WorkingDirectory') { throw 'TASK_IDENTITY_MISMATCH:unexpected_field' }
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $values = [ordered]@{
        PrincipalId=[string]$principal.GetAttribute('id'); PrincipalUserId=[string]$principal.UserId
        TriggerUserId=[string]$trigger.UserId; TriggerEnabled=[string]$trigger.Enabled
        LogonType=[string]$principal.LogonType; RunLevel=[string]$principal.RunLevel
        ActionsContext=[string]$xml.Task.Actions.GetAttribute('Context'); Command=[string]$action.Command
        Arguments=[string]$action.Arguments; WorkingDirectory=[string]$action.WorkingDirectory
        MultipleInstancesPolicy=[string]$xml.Task.Settings.MultipleInstancesPolicy
        StartWhenAvailable=[string]$xml.Task.Settings.StartWhenAvailable
        ExecutionTimeLimit=[string]$xml.Task.Settings.ExecutionTimeLimit
    }
    if ($values.PrincipalId -cne 'Author' -or $values.ActionsContext -cne 'Author' -or
        $values.PrincipalUserId -cne $sid -or $values.TriggerUserId -cne $sid -or $values.TriggerEnabled -cne 'true' -or
        $values.LogonType -cne 'InteractiveToken' -or $values.RunLevel -cne 'LeastPrivilege' -or
        $values.MultipleInstancesPolicy -cne 'IgnoreNew' -or $values.StartWhenAvailable -cne 'true' -or
        $values.ExecutionTimeLimit -cne 'PT0S' -or $values.Arguments -match '(?i)token|secret|password|bearer') {
        throw 'TASK_IDENTITY_MISMATCH:least_privilege'
    }
    return [pscustomobject]$values
}

function Get-ExpectedTaskIdentity {
    if (-not (Test-Path -LiteralPath $taskFile -PathType Leaf)) { throw 'TASK_TEMPLATE_MISSING' }
    $identity = Get-TaskIdentity (Get-Content -Raw -LiteralPath $taskFile)
    $expectedCommand = (Get-Process -Id $PID).Path
    $expectedArguments = "-NoProfile -NonInteractive -WindowStyle Hidden -File `"$scanner`" -Action RunSupervisor -Profile $Profile -KitRoot `"$KitRoot`" -FreshClamTimeoutSeconds 300 -WorkerSignalTimeoutSeconds 150"
    if ($Profile -eq 'Production') { $expectedArguments += " -ProductionRelease $reference" }
    if ($identity.Command -cne $expectedCommand -or $identity.Arguments -cne $expectedArguments -or $identity.WorkingDirectory -cne $KitRoot) {
        throw 'TASK_IDENTITY_MISMATCH:template_target'
    }
    return $identity
}

function Assert-TaskIdentity([object] $State) {
    if ($State.State -cne 'present') { throw 'TASK_IDENTITY_MISMATCH:not_present' }
    $expected = Get-ExpectedTaskIdentity
    $actual = Get-TaskIdentity $State.Xml
    foreach ($property in $expected.PSObject.Properties.Name) {
        if ([string]$actual.$property -cne [string]$expected.$property) { throw "TASK_IDENTITY_MISMATCH:$property" }
    }
    return $actual
}

function Assert-KitAcl {
    $acl = Get-Acl -LiteralPath $KitRoot
    if (-not $acl.AreAccessRulesProtected) { throw 'KIT_ACL_UNPROTECTED' }
    $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $allowed = @($currentSid,'S-1-5-18','S-1-5-32-544')
    if ($acl.Owner -notin @($currentSid,[Security.Principal.WindowsIdentity]::GetCurrent().Name)) { throw 'KIT_ACL_OWNER_MISMATCH' }
    foreach ($rule in $acl.Access) {
        $sid = try { $rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } catch { '' }
        $fullControl = [Security.AccessControl.FileSystemRights]::FullControl
        if ($sid -notin $allowed -or $rule.AccessControlType -ne 'Allow' -or
            ($rule.FileSystemRights -band $fullControl) -ne $fullControl) { throw 'KIT_ACL_RULE_REFUSED' }
    }
    foreach ($sid in $allowed) {
        if (-not ($acl.Access | Where-Object { try { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -ceq $sid } catch { $false } })) {
            throw "KIT_ACL_RULE_MISSING:$sid"
        }
    }
}

function Assert-ProductionCertificateConfiguration {
    if ($Profile -ne 'Production') { return }
    $expectedDirectory = Join-Path $KitRoot 'clamav-1.5.5.win.x64/certs'
    foreach ($relative in 'runtime/Production/clamd.conf','runtime/Production/freshclam.conf') {
        $configuration = Join-Path $KitRoot $relative
        $directives = @(Get-Content -LiteralPath $configuration | ForEach-Object {
            ($_ -replace '#.*$','').Trim()
        } | Where-Object { $_ -match '^CVDCertsDirectory\s+' })
        if ($directives.Count -ne 1) {
            throw "KIT_CERTIFICATE_DIRECTIVE_REFUSED:$relative"
        }
        $configured = ($directives[0] -replace '^CVDCertsDirectory\s+','').Trim()
        if ($configured.Length -ge 2 -and $configured[0] -eq '"' -and $configured[$configured.Length - 1] -eq '"') {
            $configured = $configured.Substring(1, $configured.Length - 2)
        }
        try { $configured = [IO.Path]::GetFullPath($configured) }
        catch { throw "KIT_CERTIFICATE_PATH_REFUSED:$relative" }
        if ($configured -cne $expectedDirectory) { throw "KIT_CERTIFICATE_PATH_REFUSED:$relative" }
    }
}

function Assert-KitIntegrity([ValidateSet('Recovery','Full')] [string] $Scope) {
    if (-not (Test-Path -LiteralPath $manifestFile -PathType Leaf)) { throw 'KIT_MANIFEST_MISSING' }
    $manifest = Get-Content -Raw -LiteralPath $manifestFile | ConvertFrom-Json
    if ($manifest.schema -ne 2 -or $manifest.sourceTreeDirty -ne $false -or [string]$manifest.approvedSourceSha -notmatch '^[0-9a-f]{40}$') {
        throw 'KIT_MANIFEST_REFUSED'
    }
    $entries = @($manifest.files); $paths = @{}
    foreach ($entry in $entries) {
        $relative = [string]$entry.path
        if ($relative -notmatch '^[A-Za-z0-9._+/-]+$' -or $relative.Contains('..')) { throw 'KIT_MANIFEST_PATH_REFUSED' }
        if ($paths.ContainsKey($relative)) { throw 'KIT_MANIFEST_DUPLICATE' }
        $paths[$relative] = $entry
    }
    $recoveryRequired = @('Scanner-Documents.ps1','Manage-ScannerAutostart.ps1','TaskScheduler.ps1',"runtime/$Profile/$taskName.xml")
    $fullRequired = @($recoveryRequired)
    if ($Profile -eq 'Production') {
        $fullRequired += @($certificateRelative,'runtime/Production/clamd.conf','runtime/Production/freshclam.conf')
    }
    $required = if ($Scope -eq 'Full') { $fullRequired } else { $recoveryRequired }
    foreach ($relative in $required) {
        if (-not $paths.ContainsKey($relative)) { throw "KIT_MANIFEST_REQUIRED_MISSING:$relative" }
    }
    if ($Profile -eq 'Production' -and $Scope -eq 'Full') {
        $certificateEntry = $paths[$certificateRelative]
        if ([long]$certificateEntry.bytes -ne $certificateBytes -or
            [string]$certificateEntry.sha256 -cne $certificateSha256) {
            throw 'KIT_CERTIFICATE_MANIFEST_REFUSED'
        }
        $certificateDirectory = Join-Path $KitRoot 'clamav-1.5.5.win.x64/certs'
        if (-not (Test-Path -LiteralPath $certificateDirectory -PathType Container)) {
            throw 'KIT_CERTIFICATE_DIRECTORY_MISSING'
        }
        $directoryItem = Get-Item -LiteralPath $certificateDirectory -Force
        $certificateItems = @(Get-ChildItem -LiteralPath $certificateDirectory -Force)
        if (($directoryItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            $certificateItems.Count -ne 1 -or $certificateItems[0].Name -cne 'clamav.crt' -or
            $certificateItems[0].PSIsContainer -or
            ($certificateItems[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'KIT_CERTIFICATE_INVENTORY_REFUSED'
        }
    }
    $selected = if ($Scope -eq 'Full') { $entries } else { @($required | ForEach-Object { $paths[$_] }) }
    foreach ($entry in $selected) {
        $file = [IO.Path]::GetFullPath((Join-Path $KitRoot ([string]$entry.path)))
        if (-not $file.StartsWith($KitRoot + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase) -or
            -not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "KIT_FILE_MISSING:$($entry.path)" }
        $item = Get-Item -LiteralPath $file
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "KIT_FILE_LINK_REFUSED:$($entry.path)" }
        $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($item.Length -ne [long]$entry.bytes -or $hash -cne [string]$entry.sha256) { throw "KIT_FILE_MISMATCH:$($entry.path)" }
    }
    if ($Scope -eq 'Full') { Assert-ProductionCertificateConfiguration }
    if ($Scope -eq 'Full') {
        $actual = @(Get-ChildItem -LiteralPath $KitRoot -File -Recurse -Force | Where-Object Name -ne 'manifest.json' |
            ForEach-Object { $_.FullName.Substring($KitRoot.Length + 1).Replace('\','/') })
        if ($actual.Count -ne $entries.Count -or @($actual | Where-Object { -not $paths.ContainsKey($_) }).Count) { throw 'KIT_MANIFEST_CLOSURE_MISMATCH' }
    }
    Assert-KitAcl
    return $manifest
}

if ($Action -eq 'Plan') {
    [pscustomobject]@{ Action='Install'; Profile=$Profile; ProjectRef=$reference; TaskName=$taskName; RequiredAuthorization=$installAuthorization;
        LeastPrivilege=$true; InteractiveLogonOnly=$true; InstallsService=$false; StartsScannerNow=$false; MutatesSystem=$false; IdentityVerificationRequired=$true }
    return
}
if ($Action -eq 'VerifyKit') {
    $manifest = Assert-KitIntegrity Full; $expected = Get-ExpectedTaskIdentity; $state = Get-TaskState
    if ($state.State -eq 'present') { [void](Assert-TaskIdentity $state) }
    [pscustomobject]@{ KitVerified=$true; ApprovedSourceSha=$manifest.approvedSourceSha; TaskState=$state.State;
        TaskIdentityVerified=($state.State -eq 'present'); Command=$expected.Command; MutatesSystem=$false }
    return
}
if ($Action -eq 'Status') {
    [void](Assert-KitIntegrity Recovery); $state = Get-TaskState; $identityVerified = $false
    if ($state.State -eq 'present') { [void](Assert-TaskIdentity $state); $identityVerified = $true }
    $scannerStatus = if ($SchedulerFixture) { @('offline_fixture_no_scanner_query') } else { Invoke-Scanner 'Status' }
    [pscustomobject]@{ Profile=$Profile; ProjectRef=$reference; TaskName=$taskName; Installed=($state.State -eq 'present'); TaskState=$state.State;
        TaskIdentityVerified=$identityVerified; Scanner=$scannerStatus; MutatesSystem=$false }
    return
}
if ($Action -eq 'Install') {
    if ($Authorization -cne $installAuthorization) { throw "Autorisation explicite absente. Valeur attendue : $installAuthorization" }
    $state = Get-TaskState
    if ($state.State -eq 'present') { [void](Assert-TaskIdentity $state); throw 'TASK_ALREADY_PRESENT_VERIFIED' }
    [void](Assert-KitIntegrity Full); [void](Get-ExpectedTaskIdentity)
    $preflight = Invoke-Scanner 'Preflight'
    if (-not ($preflight | Where-Object { $_.NetworkContact -eq $false -and $_.ProcessStarted -eq $false })) { throw 'Précontrôle local incomplet.' }
    if (-not $PSCmdlet.ShouldProcess($taskName, 'Installer la tâche de démarrage vérifiée')) { Write-Output 'autostart_install_skipped_identity_verified'; return }
    & $scheduler /Create /TN $taskName /XML $taskFile | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'TASK_CREATE_FAILED' }
    [void](Assert-TaskIdentity (Get-TaskState))
    Write-Output 'autostart_installed_not_started_identity_verified'; return
}
if ($Authorization -cne $uninstallAuthorization) { throw "Autorisation explicite absente. Valeur attendue : $uninstallAuthorization" }
$state = Get-TaskState
if ($state.State -eq 'absent') { Write-Output 'autostart_certainly_absent'; Write-Output 'runtime_and_evidence_retained'; return }
[void](Assert-KitIntegrity Recovery); [void](Assert-TaskIdentity $state)
if (-not $PSCmdlet.ShouldProcess($taskName, 'Arrêter le scanner puis supprimer la tâche vérifiée')) { Write-Output 'autostart_uninstall_skipped_identity_verified'; return }
[void](Assert-TaskIdentity (Get-TaskState))
[void](Invoke-Scanner 'Stop')
& $scheduler /Delete /TN $taskName /F | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'TASK_DELETE_FAILED' }
if ((Get-TaskState).State -ne 'absent') { throw 'TASK_DELETE_NOT_CONFIRMED' }
Write-Output 'autostart_removed_scanner_stopped_identity_verified'
Write-Output 'runtime_and_evidence_retained'
