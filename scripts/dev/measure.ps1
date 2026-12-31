<#
.SYNOPSIS
    CPU, memory and handles of a running app with everything it started, WebView2 included.

.DESCRIPTION
    Reads only. CPU is the exact processor time used between two moments, as a share of the whole machine (what Task
    Manager shows) and of one core. Memory is the private working set, also what Task
    Manager shows. 'Committed' is everything the processes have reserved, whether it is in RAM or not.

.EXAMPLE
    .\scripts\dev\measure.ps1 -RootId 1234 -Seconds 60
#>
param([Parameter(Mandatory)][int[]]$RootId, [int]$Seconds = 60, [int]$Samples = 1)
$ErrorActionPreference = 'Stop'

function Get-Tree {
    $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, CreationDate
    $ids = New-Object System.Collections.Generic.HashSet[int]
    $born = @{}; foreach ($p in $all) { $born[[int]$p.ProcessId] = $p.CreationDate }
    $RootId | ForEach-Object { [void]$ids.Add($_) }
    do {
        $before = $ids.Count
        # Windows reuses process ids: a child is only a child when it is younger than its parent.
        foreach ($p in $all) {
            $parent = [int]$p.ParentProcessId
            if ($ids.Contains($parent) -and $born[$parent] -le $p.CreationDate) { [void]$ids.Add([int]$p.ProcessId) }
        }
    } while ($ids.Count -ne $before)
    $all | Where-Object { $ids.Contains([int]$_.ProcessId) }
}
function Get-Snapshot {
    $memory = @{}
    foreach ($m in Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess, WorkingSetPrivate) { $memory[[int]$m.IDProcess] = [double]$m.WorkingSetPrivate }
    foreach ($p in Get-Tree) {
        $live = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
        if ($live) {
            [pscustomobject]@{ Id = [int]$p.ProcessId; Name = $p.Name; Cpu = $live.TotalProcessorTime.TotalMilliseconds; MB = $memory[[int]$p.ProcessId] / 1MB; Committed = $live.PrivateMemorySize64 / 1MB; Handles = $live.HandleCount; Threads = $live.Threads.Count }
        }
    }
}
$cores = [Environment]::ProcessorCount
foreach ($n in 1..$Samples) {
    $a = @(Get-Snapshot); $clock = [Diagnostics.Stopwatch]::StartNew()
    Start-Sleep -Seconds $Seconds
    $b = @(Get-Snapshot); $ms = $clock.ElapsedMilliseconds
    $rows = foreach ($p in $b) {
        $old = $a | Where-Object Id -eq $p.Id
        $used = $p.Cpu - $(if ($old) { $old.Cpu } else { 0 })
        [pscustomobject]@{ Name = $p.Name; Id = $p.Id; 'CPU ms' = [math]::Round($used); 'Private MB' = [math]::Round($p.MB, 1); 'Committed MB' = [math]::Round($p.Committed, 1); Handles = $p.Handles; Threads = $p.Threads }
    }
    if ($Samples -eq 1) { $rows | Format-Table -AutoSize | Out-String | Write-Output }
    $cpu = ($rows | Measure-Object 'CPU ms' -Sum).Sum
    '{0}  {1} processes, {2:N3} % of the PC ({3:N2} % of one core) over {4:N0} s, {5:N1} MB private, {8:N0} MB committed, {6} handles, {7} threads' -f (Get-Date -Format 'HH:mm:ss'), $rows.Count, ($cpu / $ms / $cores * 100), ($cpu / $ms * 100), ($ms / 1000), ($rows | Measure-Object 'Private MB' -Sum).Sum, ($rows | Measure-Object Handles -Sum).Sum, ($rows | Measure-Object Threads -Sum).Sum, ($rows | Measure-Object 'Committed MB' -Sum).Sum
}
