[CmdletBinding()]
param(
    [string] $ScratchRoot = [IO.Path]::GetTempPath(),
    [switch] $KeepArtifacts
)

$ErrorActionPreference = 'Stop'
$helper = Join-Path $PSScriptRoot 'test-fixtures/TestWorkspace.ps1'
. $helper
$outerPrefix = 'devisia-scanner-autostart-'
$outer = New-ScannerTestWorkspace -ScratchRoot $ScratchRoot -Prefix $outerPrefix
$kit = Join-Path $outer 'kit'
$fixtures = Join-Path $outer 'fixtures'
$oldFixtureGate = $env:DEVISIA_SCANNER_SCHEDULER_FIXTURE
$oldFixturePath = $env:DEVISIA_SCANNER_SCHEDULER_FIXTURE_PATH
$oldCvdCertsDirectory = $env:CVD_CERTS_DIR

function Write-Fixture([string] $Path, [string] $State, [string] $XmlFile = '', [string] $Code = '') {
    [pscustomobject]@{ state=$State; xmlFile=$XmlFile; code=$Code } | ConvertTo-Json | Set-Content -LiteralPath $Path -Encoding utf8NoBOM
}
function Protect-Kit([string] $Path) {
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true,$false)
    $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl.SetOwner($owner)
    foreach ($identity in @($owner,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'),[Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
    }
    Set-Acl -LiteralPath $Path -AclObject $acl
}
function Write-Manifest([string] $Path) {
    $files = @(Get-ChildItem -LiteralPath $Path -File -Recurse -Force | Where-Object Name -ne 'manifest.json' | ForEach-Object {
        [pscustomobject]@{ path=$_.FullName.Substring($Path.Length+1).Replace('\','/'); bytes=$_.Length;
            sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
    })
    [ordered]@{ schema=2; approvedSourceSha=('a'*40); sourceTreeDirty=$false; files=$files } |
        ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $Path 'manifest.json') -Encoding utf8NoBOM
}
function Expect-Failure([scriptblock] $Operation, [string] $Pattern) {
    try { & $Operation; throw "Expected failure: $Pattern" } catch { if ($_.Exception.Message -notmatch $Pattern) { throw } }
}

try {
    $env:CVD_CERTS_DIR = $null
    New-Item -ItemType Directory -Path $kit,$fixtures,(Join-Path $kit 'runtime/Qualification'),(Join-Path $kit 'clamav-1.5.5.win.x64') -Force | Out-Null
    foreach ($file in 'Scanner-Documents.ps1','Manage-ScannerAutostart.ps1','TaskScheduler.ps1','worker-portable.py') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $kit
    }
    foreach ($file in 'clamd.exe','clamdscan.exe','freshclam.exe') { Set-Content -LiteralPath (Join-Path $kit "clamav-1.5.5.win.x64/$file") -Value 'fixture' -Encoding ascii }
    Set-Content -LiteralPath (Join-Path $kit 'runtime/Qualification/scanner-token.dpapi') -Value 'fixture' -Encoding ascii
    Set-Content -LiteralPath (Join-Path $kit 'runtime/Qualification/clamd.conf') -Value @('TCPAddr 127.0.0.1','TCPSocket 23312') -Encoding ascii
    Set-Content -LiteralPath (Join-Path $kit 'runtime/Qualification/freshclam.conf') -Value 'DatabaseMirror fixture.invalid' -Encoding ascii
    [pscustomobject]@{ projectRef='vibvekzkhadsiabfvhkp'; organizationId='11111111-1111-1111-1111-111111111111';
        tokenFile=(Join-Path $kit 'runtime/Qualification/scanner-token.dpapi') } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $kit 'runtime/Qualification/.env.scanner.local') -Encoding utf8NoBOM

    $absent = Join-Path $fixtures 'absent.json'; Write-Fixture $absent absent
    $errorFixture = Join-Path $fixtures 'error.json'; Write-Fixture $errorFixture error -Code ACCESS_DENIED
    $env:DEVISIA_SCANNER_SCHEDULER_FIXTURE='offline-test-v1'; $env:DEVISIA_SCANNER_SCHEDULER_FIXTURE_PATH=$absent
    [void](& (Join-Path $kit 'Scanner-Documents.ps1') -Action PrepareAutostart -Profile Qualification -KitRoot $kit)
    $taskXml = Join-Path $kit 'runtime/Qualification/Devisia-Scanner-Qualification.xml'
    $exactXml = Join-Path $fixtures 'exact.xml'; Copy-Item -LiteralPath $taskXml -Destination $exactXml
    $present = Join-Path $fixtures 'present.json'; Write-Fixture $present present -XmlFile $exactXml
    [xml]$foreignDocument = Get-Content -Raw -LiteralPath $taskXml
    $foreignDocument.Task.Actions.Exec.WorkingDirectory = 'D:\Foreign-Scanner'
    $foreignXml = Join-Path $fixtures 'foreign.xml'; $foreignDocument.Save($foreignXml)
    $foreign = Join-Path $fixtures 'foreign.json'; Write-Fixture $foreign present -XmlFile $foreignXml
    Protect-Kit $kit; Write-Manifest $kit

    $manager = Join-Path $kit 'Manage-ScannerAutostart.ps1'
    $plan = & $manager -Action Plan -Profile Qualification -KitRoot $kit -SchedulerFixture $absent
    if ($plan.MutatesSystem -ne $false -or $plan.IdentityVerificationRequired -ne $true) { throw 'Plan contract incomplete.' }
    $status = & $manager -Action Status -Profile Qualification -KitRoot $kit -SchedulerFixture $absent
    if ($status.TaskState -cne 'absent' -or $status.Installed -ne $false) { throw 'Certain absence was not preserved.' }
    Expect-Failure { & $manager -Action Status -Profile Qualification -KitRoot $kit -SchedulerFixture $errorFixture } 'TASK_STATE_UNREADABLE:ACCESS_DENIED'
    $status = & $manager -Action Status -Profile Qualification -KitRoot $kit -SchedulerFixture $present
    if (-not $status.Installed -or -not $status.TaskIdentityVerified) { throw 'Exact task identity was not accepted.' }
    Expect-Failure { & $manager -Action Status -Profile Qualification -KitRoot $kit -SchedulerFixture $foreign } 'TASK_IDENTITY_MISMATCH:WorkingDirectory'

    $install = @(& $manager -Action Install -Profile Qualification -KitRoot $kit -SchedulerFixture $absent `
        -Authorization 'INSTALL:Devisia-Scanner-Qualification:vibvekzkhadsiabfvhkp' -WhatIf)
    if ($install -notcontains 'autostart_install_skipped_identity_verified') { throw 'WhatIf install did not prove identity gate.' }
    $stopFile = Join-Path $kit 'runtime/Qualification/supervisor.stop'
    Expect-Failure { & $manager -Action Uninstall -Profile Qualification -KitRoot $kit -SchedulerFixture $foreign `
        -Authorization 'UNINSTALL:Devisia-Scanner-Qualification:vibvekzkhadsiabfvhkp' -WhatIf } 'TASK_IDENTITY_MISMATCH:WorkingDirectory'
    if (Test-Path -LiteralPath $stopFile) { throw 'Foreign task reached scanner stop.' }
    $uninstall = @(& $manager -Action Uninstall -Profile Qualification -KitRoot $kit -SchedulerFixture $present `
        -Authorization 'UNINSTALL:Devisia-Scanner-Qualification:vibvekzkhadsiabfvhkp' -WhatIf)
    if ($uninstall -notcontains 'autostart_uninstall_skipped_identity_verified' -or (Test-Path -LiteralPath $stopFile)) { throw 'WhatIf uninstall mutated the kit.' }
    Expect-Failure { & $manager -Action Install -Profile Qualification -KitRoot $kit -SchedulerFixture $absent `
        -Authorization 'INSTALL:Devisia-Scanner-Qualification:vibvekzkhadsiabfvhkp' } 'TASK_FIXTURE_MUTATION_REFUSED'

    # Production certificate integrity is checked for verification and install,
    # while status and a verified uninstall remain available for recovery.
    # The fixture gate plus -WhatIf guarantee that no real task is read or changed.
    $productionKit = Join-Path $outer 'production kit with spaces'
    $productionRuntime = Join-Path $productionKit 'runtime/Production'
    $productionVendor = Join-Path $productionKit 'clamav-1.5.5.win.x64'
    $productionCerts = Join-Path $productionVendor 'certs'
    New-Item -ItemType Directory -Path $productionRuntime,$productionCerts -Force | Out-Null
    foreach ($file in 'Scanner-Documents.ps1','Manage-ScannerAutostart.ps1','TaskScheduler.ps1','worker-portable.py') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $productionKit
    }
    foreach ($file in 'clamd.exe','clamdscan.exe','freshclam.exe') {
        Set-Content -LiteralPath (Join-Path $productionVendor $file) -Value 'fixture' -Encoding ascii
    }
    $productionCertificate = Join-Path $productionCerts 'clamav.crt'
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'test-fixtures/clamav.crt') -Destination $productionCertificate
    $quotedCerts = '"' + $productionCerts + '"'
    Set-Content -LiteralPath (Join-Path $productionRuntime 'clamd.conf') -Value @(
        'TCPAddr 127.0.0.1','TCPSocket 23313',"CVDCertsDirectory $quotedCerts") -Encoding ascii
    Set-Content -LiteralPath (Join-Path $productionRuntime 'freshclam.conf') -Value `
        "CVDCertsDirectory $quotedCerts" -Encoding ascii
    $productionToken = Join-Path $productionRuntime 'scanner-token.dpapi'
    Set-Content -LiteralPath $productionToken -Value 'fixture' -Encoding ascii
    [pscustomobject]@{
        projectRef='fwuwzoxanrmsobwfnbxe'; organizationId='22222222-2222-4222-8222-222222222222'
        tokenFile=$productionToken
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $productionRuntime '.env.scanner.local') -Encoding utf8NoBOM
    [void](& (Join-Path $productionKit 'Scanner-Documents.ps1') -Action PrepareAutostart -Profile Production `
        -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $productionKit)
    $productionTaskXml = Join-Path $productionRuntime 'Devisia-Scanner-Production.xml'
    $productionExactXml = Join-Path $fixtures 'production-exact.xml'
    Copy-Item -LiteralPath $productionTaskXml -Destination $productionExactXml
    $productionPresent = Join-Path $fixtures 'production-present.json'
    Write-Fixture $productionPresent present -XmlFile $productionExactXml
    Protect-Kit $productionKit
    Write-Manifest $productionKit
    $productionManager = Join-Path $productionKit 'Manage-ScannerAutostart.ps1'
    $verified = & $productionManager -Action VerifyKit -Profile Production -ProductionRelease fwuwzoxanrmsobwfnbxe `
        -KitRoot $productionKit -SchedulerFixture $absent -WhatIf
    if (-not $verified.KitVerified) { throw 'Complete Production certificate kit was not verified.' }
    Expect-Failure { & $productionManager -Action VerifyKit -Profile Production -ProductionRelease fwuwzoxanrmsobwfnbxe `
        -KitRoot $productionKit -SchedulerFixture $absent } 'TASK_FIXTURE_PRODUCTION_REQUIRES_WHATIF'

    Set-Content -LiteralPath (Join-Path $productionRuntime 'clamd.conf') -Value @(
        'TCPAddr 127.0.0.1','TCPSocket 23313','CVDCertsDirectory "D:\Foreign Scanner\certs"') -Encoding ascii
    Write-Manifest $productionKit
    Expect-Failure { & $productionManager -Action VerifyKit -Profile Production -ProductionRelease fwuwzoxanrmsobwfnbxe `
        -KitRoot $productionKit -SchedulerFixture $absent -WhatIf } `
        'KIT_CERTIFICATE_PATH_REFUSED:runtime/Production/clamd\.conf'
    Set-Content -LiteralPath (Join-Path $productionRuntime 'clamd.conf') -Value @(
        'TCPAddr 127.0.0.1','TCPSocket 23313',"CVDCertsDirectory $quotedCerts") -Encoding ascii
    Write-Manifest $productionKit

    $certificateBytes = [IO.File]::ReadAllBytes($productionCertificate)
    $tampered = [byte[]]$certificateBytes.Clone()
    $tampered[100] = $tampered[100] -bxor 1
    [IO.File]::WriteAllBytes($productionCertificate,$tampered)
    Expect-Failure { & $productionManager -Action VerifyKit -Profile Production -ProductionRelease fwuwzoxanrmsobwfnbxe `
        -KitRoot $productionKit -SchedulerFixture $absent -WhatIf } 'KIT_FILE_MISMATCH:clamav-1\.5\.5\.win\.x64/certs/clamav\.crt'
    Expect-Failure { & $productionManager -Action Install -Profile Production -ProductionRelease fwuwzoxanrmsobwfnbxe `
        -KitRoot $productionKit -SchedulerFixture $absent -Authorization 'INSTALL:Devisia-Scanner-Production:fwuwzoxanrmsobwfnbxe' -WhatIf } `
        'KIT_FILE_MISMATCH:clamav-1\.5\.5\.win\.x64/certs/clamav\.crt'
    $recoveryStatus = & $productionManager -Action Status -Profile Production -ProductionRelease fwuwzoxanrmsobwfnbxe `
        -KitRoot $productionKit -SchedulerFixture $productionPresent -WhatIf
    if (-not $recoveryStatus.TaskIdentityVerified) { throw 'Production status was blocked by certificate damage.' }
    $recoveryUninstall = @(& $productionManager -Action Uninstall -Profile Production -ProductionRelease fwuwzoxanrmsobwfnbxe `
        -KitRoot $productionKit -SchedulerFixture $productionPresent `
        -Authorization 'UNINSTALL:Devisia-Scanner-Production:fwuwzoxanrmsobwfnbxe' -WhatIf)
    if ($recoveryUninstall -notcontains 'autostart_uninstall_skipped_identity_verified') {
        throw 'Verified Production uninstall was blocked by certificate damage.'
    }
    [IO.File]::WriteAllBytes($productionCertificate,$certificateBytes)

    Set-Content -LiteralPath (Join-Path $productionCerts 'unexpected.crt') -Value 'refused' -Encoding ascii
    Write-Manifest $productionKit
    Expect-Failure { & $productionManager -Action VerifyKit -Profile Production -ProductionRelease fwuwzoxanrmsobwfnbxe `
        -KitRoot $productionKit -SchedulerFixture $absent -WhatIf } 'KIT_CERTIFICATE_INVENTORY_REFUSED'
    Remove-Item -LiteralPath (Join-Path $productionCerts 'unexpected.crt') -Force
    Write-Manifest $productionKit

    $savedCertificate = Join-Path $outer 'saved-clamav.crt'
    Move-Item -LiteralPath $productionCertificate -Destination $savedCertificate
    Write-Manifest $productionKit
    Expect-Failure { & $productionManager -Action VerifyKit -Profile Production -ProductionRelease fwuwzoxanrmsobwfnbxe `
        -KitRoot $productionKit -SchedulerFixture $absent -WhatIf } `
        'KIT_MANIFEST_REQUIRED_MISSING:clamav-1\.5\.5\.win\.x64/certs/clamav\.crt'
    $missingStatus = & $productionManager -Action Status -Profile Production -ProductionRelease fwuwzoxanrmsobwfnbxe `
        -KitRoot $productionKit -SchedulerFixture $productionPresent -WhatIf
    if (-not $missingStatus.TaskIdentityVerified) { throw 'Production status was blocked by a missing certificate.' }
    $missingUninstall = @(& $productionManager -Action Uninstall -Profile Production -ProductionRelease fwuwzoxanrmsobwfnbxe `
        -KitRoot $productionKit -SchedulerFixture $productionPresent `
        -Authorization 'UNINSTALL:Devisia-Scanner-Production:fwuwzoxanrmsobwfnbxe' -WhatIf)
    if ($missingUninstall -notcontains 'autostart_uninstall_skipped_identity_verified') {
        throw 'Verified Production uninstall was blocked by a missing certificate.'
    }
    Move-Item -LiteralPath $savedCertificate -Destination $productionCertificate
    Write-Manifest $productionKit

    $victim = Join-Path $outer ('devisia-scanner-victim-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $victim | Out-Null
    $sentinel = Join-Path $victim 'retain.txt'; Set-Content -LiteralPath $sentinel -Value retain
    Expect-Failure { Remove-ScannerTestWorkspace -Path $victim -ScratchRoot $outer -Prefix 'devisia-scanner-victim-' } 'TEST_WORKSPACE_DELETE_REFUSED'
    if (-not (Test-Path -LiteralPath $sentinel)) { throw 'Workspace helper deleted an unowned folder.' }

    Write-Output 'SCANNER_AUTOSTART_TESTS_OK'
} finally {
    $env:DEVISIA_SCANNER_SCHEDULER_FIXTURE=$oldFixtureGate
    $env:DEVISIA_SCANNER_SCHEDULER_FIXTURE_PATH=$oldFixturePath
    $env:CVD_CERTS_DIR=$oldCvdCertsDirectory
    if (-not $KeepArtifacts) {
        Remove-ScannerTestWorkspace -Path $outer -ScratchRoot $ScratchRoot -Prefix $outerPrefix
    }
}
