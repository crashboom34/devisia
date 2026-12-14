function Get-ScannerTaskState {
    param(
        [Parameter(Mandatory)]
        [string] $TaskName,
        [string] $FixturePath = ''
    )

    if ($TaskName -notmatch '^Devisia-Scanner-(Qualification|Production)$') {
        throw 'TASK_NAME_REFUSED'
    }
    if ($FixturePath) {
        $fixture = Get-Content -Raw -LiteralPath ([IO.Path]::GetFullPath($FixturePath)) | ConvertFrom-Json
        if ($fixture.state -eq 'absent') {
            return [pscustomobject]@{ State = 'absent'; Xml = $null; Source = 'fixture' }
        }
        if ($fixture.state -eq 'error') {
            $code = ([string]$fixture.code -replace '[^A-Za-z0-9_.-]','_')
            if (-not $code) { $code = 'UNSPECIFIED' }
            $code = $code.Substring(0, [Math]::Min(48, $code.Length))
            throw "TASK_STATE_UNREADABLE:$code"
        }
        if ($fixture.state -ne 'present' -or -not $fixture.xmlFile) {
            throw 'TASK_FIXTURE_INVALID'
        }
        $xmlPath = [IO.Path]::GetFullPath([string]$fixture.xmlFile)
        if (-not (Test-Path -LiteralPath $xmlPath -PathType Leaf)) { throw 'TASK_FIXTURE_XML_MISSING' }
        return [pscustomobject]@{
            State = 'present'
            Xml = Get-Content -Raw -LiteralPath $xmlPath
            Source = 'fixture'
        }
    }

    $service = $null
    $folder = $null
    $task = $null
    try {
        $service = New-Object -ComObject 'Schedule.Service'
        $service.Connect()
        $folder = $service.GetFolder('\')
        try {
            $task = $folder.GetTask("\$TaskName")
        } catch {
            $hresult = $_.Exception.HResult -band 0xffffffffL
            if ($hresult -eq 0x80070002L) {
                return [pscustomobject]@{ State = 'absent'; Xml = $null; Source = 'scheduler' }
            }
            throw ('TASK_STATE_UNREADABLE:0x{0:X8}' -f $hresult)
        }
        if (-not $task.Xml) { throw 'TASK_STATE_UNREADABLE:EMPTY_XML' }
        return [pscustomobject]@{ State = 'present'; Xml = [string]$task.Xml; Source = 'scheduler' }
    } catch {
        if ($_.Exception.Message -like 'TASK_STATE_UNREADABLE:*') { throw }
        $hresult = $_.Exception.HResult -band 0xffffffffL
        throw ('TASK_STATE_UNREADABLE:0x{0:X8}' -f $hresult)
    } finally {
        foreach ($value in @($task,$folder,$service)) {
            if ($null -ne $value -and [Runtime.InteropServices.Marshal]::IsComObject($value)) {
                [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($value)
            }
        }
    }
}
