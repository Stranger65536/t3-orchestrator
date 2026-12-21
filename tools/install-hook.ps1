param([Parameter(Mandatory=$true)][string]$PlanPath)
$ErrorActionPreference = 'Stop'
$plan = Get-Content -LiteralPath $PlanPath -Raw | ConvertFrom-Json
function Test-CurrentJob {
  if (-not $plan.token) { return $true }
  $active = [IO.File]::ReadAllText($plan.activePlan) | ConvertFrom-Json
  return $active.token -eq $plan.token
}
function Show-Step([string]$Message, [string]$Color) {
  if (-not $plan.offline) { Write-Host $Message -ForegroundColor $Color }
}
function Write-Status([string]$State, [string]$Message, [string]$Step) {
  $colors = @{scheduled="Cyan"; installed="Cyan"; error="Red"}
  $steps = @{launch=2;close=3;replace=4;verify=5}
  Show-Step ("[" + $steps[$Step] + "/5] " + $Message) $colors[$State]
  $temp = $plan.status + '.worker'
  [IO.File]::WriteAllText($temp, (@{state=$State; message=$Message; step=$Step; workerStarted=$true} | ConvertTo-Json -Compress))
  if ([IO.File]::Exists($plan.status)) {
    $discard = $temp + ".previous"
    [IO.File]::Replace($temp, $plan.status, $discard, $false)
    [IO.File]::Delete($discard)
  } else { [IO.File]::Move($temp, $plan.status) }
}
function Get-Digest([string]$File) {
  $stream = [IO.File]::OpenRead($File)
  $sha = [Security.Cryptography.SHA256]::Create()
  try { [BitConverter]::ToString($sha.ComputeHash($stream)).Replace("-", "") }
  finally { $sha.Dispose(); $stream.Dispose() }
}
function Restore-Archive {
  if ((Get-Digest $plan.archive) -ne $plan.stagedHash -or (Get-Digest $plan.backup) -ne $plan.originalHash) {
    throw 'The archives changed after installation. The backup was kept for manual recovery.'
  }
  $failed = $plan.backup + ".failed"
  [IO.File]::Replace($plan.backup, $plan.archive, $failed, $false)
}
function Open-App {
  [Diagnostics.Process]::Start($plan.app) | Out-Null
}
$closed = $false
$installed = $false
$step = 'prepare'
try {
  if (-not (Test-CurrentJob)) { exit 0 }
  Show-Step "T3 Orchestrator installer" Cyan
  Write-Status 'scheduled' '[1/5] Preparing and verifying the archive.' 'prepare'
  if ($plan.prepareFile) {
    $previousMode = $env:ELECTRON_RUN_AS_NODE
    try {
      $env:ELECTRON_RUN_AS_NODE = '1'
      & $plan.executable $plan.prepareFile $PlanPath | Out-Host
      if ($LASTEXITCODE -ne 0) { throw 'Archive preparation failed. See the installer output.' }
    } finally { $env:ELECTRON_RUN_AS_NODE = $previousMode }
    $plan = [IO.File]::ReadAllText($PlanPath) | ConvertFrom-Json
  }
  Show-Step "[1/5] Archive staged and verified." Green
  $step = 'launch'
  Write-Status 'scheduled' 'Verifying the staged archive.' $step
  Start-Sleep -Milliseconds 900
  if ((Get-Digest $plan.stage) -ne $plan.stagedHash) { throw 'The staged archive failed verification.' }
  $step = 'close'
  if (-not $plan.offline) {
    Write-Status 'scheduled' 'Waiting for T3EX and its backend to close.' $step
    $windows = @(Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($plan.app)) -ErrorAction SilentlyContinue |
      Where-Object { $_.Path -eq $plan.app -and $_.MainWindowHandle -ne 0 })
    if ($windows.Count -ne 1) { throw 'Keep one T3EX window open and try again.' }
    $desktop = $windows[0]
    if (-not $desktop.CloseMainWindow()) { throw 'T3EX did not accept the restart request.' }
    if (-not $desktop.WaitForExit(25000)) { throw 'T3EX did not exit. Close other windows or finish active work before retrying.' }
    $closed = $true
    $backend = Get-Process -Id $plan.backendPid -ErrorAction SilentlyContinue
    if ($backend -and -not $backend.WaitForExit(12000)) { throw 'The T3EX backend did not shut down.' }
  }
  if (-not (Test-CurrentJob)) { throw 'This install attempt has been superseded.' }
  $step = 'replace'
  Write-Status 'scheduled' 'Installing the verified archive and keeping a rollback copy.' $step
  if ((Get-Digest $plan.archive) -ne $plan.originalHash) { throw 'T3EX changed after verification. The original archive was kept.' }
  if (Test-Path -LiteralPath $plan.backup) { throw 'The rollback path already exists.' }
  [IO.File]::Replace($plan.stage, $plan.archive, $plan.backup, $false)
  $installed = $true
  if ((Get-Digest $plan.archive) -ne $plan.stagedHash) { throw 'The installed archive failed verification.' }
  $step = 'verify'
  Write-Status 'installed' 'Archive replaced. Restarting T3EX to verify the result.' $step
  if (-not $plan.offline) {
    Open-App
    $deadline = [DateTime]::UtcNow.AddSeconds(35)
    do {
      Start-Sleep -Milliseconds 600
      $result = [IO.File]::ReadAllText($plan.status) | ConvertFrom-Json
    } while ($result.state -eq "installed" -and [DateTime]::UtcNow -lt $deadline)
    if ($result.state -eq "ready") { Show-Step ("[5/5] " + $result.message) Green }
    elseif ($result.state -eq "error") { Show-Step $result.message Red }
    else { Show-Step "Archive replaced. T3EX has not confirmed the result yet." Yellow }
  }
} catch {
  $message = $_.Exception.Message
  if ($installed) {
    try { Restore-Archive } catch { $message += ' Rollback needs attention. ' + $_.Exception.Message }
  }
  if (Test-CurrentJob) { Write-Status 'error' $message $step }
  if (-not $closed) { exit 1 }
  if ($closed) { try { Open-App } catch {} }
} finally {
  if (Test-Path -LiteralPath $plan.stage) { Remove-Item -LiteralPath $plan.stage -Force }
  if ($plan.token) { [IO.File]::Delete($PlanPath) }
  if (-not $plan.offline) { Read-Host "Press Enter to close this window" | Out-Null }
}
