param([Parameter(Mandatory=$true)][string]$WorkerPath,[Parameter(Mandatory=$true)][string]$PlanPath)
$ErrorActionPreference = 'Stop'
$exe = [IO.Path]::Combine($PSHOME, 'powershell.exe')
$arguments = '-NoProfile -ExecutionPolicy RemoteSigned -File "' + $WorkerPath + '" "' + $PlanPath + '"'
$shell = New-Object -ComObject Shell.Application
$shell.ShellExecute($exe, $arguments, [IO.Path]::GetDirectoryName($WorkerPath), 'open', 1)
