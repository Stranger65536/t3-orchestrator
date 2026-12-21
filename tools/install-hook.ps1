param([Parameter(Mandatory=$true)][string]$PlanPath)
$ErrorActionPreference = 'Stop'
$plan = Get-Content -LiteralPath $PlanPath -Raw | ConvertFrom-Json
function Test-CurrentJob {
  if (-not $plan.token) { return $true }
  $active = [IO.File]::ReadAllText($plan.activePlan) | ConvertFrom-Json
  return $active.token -eq $plan.token
}
function Write-Status([string]$State, [string]$Message, [string]$Step) {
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
$step = 'launch'
try {
  if (-not (Test-CurrentJob)) { exit 0 }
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
  Write-Status 'installed' 'Hook installed. Restarting T3EX to verify the preset.' $step
  if (-not $plan.offline) { Open-App }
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
}
