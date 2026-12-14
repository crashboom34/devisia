function Get-SafeScratchRoot([string] $ScratchRoot) {
    $resolved = [IO.Path]::GetFullPath($ScratchRoot)
    [void](New-Item -ItemType Directory -Path $resolved -Force)
    $item = Get-Item -LiteralPath $resolved
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'TEST_SCRATCH_ROOT_REFUSED'
    }
    return $item.FullName.TrimEnd([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar)
}

function New-ScannerTestWorkspace {
    param(
        [Parameter(Mandatory)] [string] $ScratchRoot,
        [Parameter(Mandatory)] [ValidatePattern('^devisia-scanner-[a-z-]+-$')] [string] $Prefix
    )
    $scratch = Get-SafeScratchRoot $ScratchRoot
    $leaf = $Prefix + [guid]::NewGuid().ToString('N')
    $target = [IO.Path]::GetFullPath((Join-Path $scratch $leaf))
    if ([IO.Directory]::GetParent($target).FullName.TrimEnd('\') -cne $scratch.TrimEnd('\')) {
        throw 'TEST_WORKSPACE_PARENT_REFUSED'
    }
    [void](New-Item -ItemType Directory -Path $target)
    [pscustomobject]@{
        schema = 1
        scratchRoot = $scratch
        workspace = $target
        prefix = $Prefix
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $target '.devisia-test-workspace.json') -Encoding utf8NoBOM
    return $target
}

function Remove-ScannerTestWorkspace {
    param(
        [Parameter(Mandatory)] [string] $Path,
        [Parameter(Mandatory)] [string] $ScratchRoot,
        [Parameter(Mandatory)] [ValidatePattern('^devisia-scanner-[a-z-]+-$')] [string] $Prefix
    )
    if (-not (Test-Path -LiteralPath $Path)) { return }
    $scratch = Get-SafeScratchRoot $ScratchRoot
    $target = [IO.Path]::GetFullPath($Path)
    $leaf = [IO.Path]::GetFileName($target)
    $parent = [IO.Directory]::GetParent($target).FullName.TrimEnd('\')
    if ($parent -cne $scratch.TrimEnd('\') -or $leaf -notmatch ('^' + [regex]::Escape($Prefix) + '[0-9a-f]{32}$')) {
        throw 'TEST_WORKSPACE_DELETE_REFUSED'
    }
    $item = Get-Item -LiteralPath $target
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'TEST_WORKSPACE_DELETE_REFUSED'
    }
    $markerPath = Join-Path $target '.devisia-test-workspace.json'
    if (-not (Test-Path -LiteralPath $markerPath -PathType Leaf)) { throw 'TEST_WORKSPACE_DELETE_REFUSED' }
    $marker = Get-Content -Raw -LiteralPath $markerPath | ConvertFrom-Json
    if ($marker.schema -ne 1 -or [string]$marker.scratchRoot -cne $scratch -or
        [string]$marker.workspace -cne $target -or [string]$marker.prefix -cne $Prefix) {
        throw 'TEST_WORKSPACE_DELETE_REFUSED'
    }
    Remove-Item -LiteralPath $target -Recurse -Force
}
