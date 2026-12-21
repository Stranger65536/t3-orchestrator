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
  $colors = @{scheduled="Cyan"; installed="Cyan"; cancelled="Yellow"; error="Red"}
  Show-Step $Message $colors[$State]
  $temp = $plan.status + '.worker'
  [IO.File]::WriteAllText($temp, (@{state=$State; message=$Message; step=$Step; workerStarted=$true; workerPid=$PID} | ConvertTo-Json -Compress))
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
function Initialize-DesktopLaunch {
  Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public sealed class T3DesktopLaunch {
  public string CommandLine;
  public string Directory;
  private string environment;

  [DllImport("kernel32", SetLastError = true)]
  private static extern IntPtr OpenProcess(int access, bool inherit, int pid);
  [DllImport("kernel32")]
  private static extern bool CloseHandle(IntPtr handle);
  [DllImport("ntdll")]
  private static extern int NtQueryInformationProcess(IntPtr handle, int kind, IntPtr[] info, int size, out int length);
  [DllImport("kernel32", SetLastError = true)]
  private static extern bool ReadProcessMemory(IntPtr handle, IntPtr address, byte[] buffer, IntPtr size, out IntPtr read);

  [StructLayout(LayoutKind.Sequential)]
  private struct StartupInfo {
    public int size;
    public IntPtr reserved, desktop, title;
    public int x, y, width, height, xChars, yChars, fill, flags;
    public short show, reservedSize;
    public IntPtr reservedBytes, stdin, stdout, stderr;
  }
  [StructLayout(LayoutKind.Sequential)]
  private struct ProcessInfo {
    public IntPtr process, thread;
    public int pid, tid;
  }
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
  private static extern bool CreateProcessW(string app, StringBuilder command, IntPtr processSecurity,
    IntPtr threadSecurity, bool inheritHandles, int flags, IntPtr env, string directory,
    ref StartupInfo startup, out ProcessInfo process);

  private static byte[] Read(IntPtr handle, long address, int size) {
    var bytes = new byte[size];
    IntPtr read;
    if (!ReadProcessMemory(handle, new IntPtr(address), bytes, new IntPtr(size), out read) || read.ToInt64() != size)
      throw new InvalidOperationException("Could not read the T3EX launch context.");
    return bytes;
  }

  public static T3DesktopLaunch Capture(int pid, string commandLine) {
    if (IntPtr.Size != 8 || String.IsNullOrEmpty(commandLine))
      throw new InvalidOperationException("Could not identify the 64-bit T3EX launch.");
    IntPtr handle = OpenProcess(0x410, false, pid);
    if (handle == IntPtr.Zero) throw new InvalidOperationException("Could not open the running T3EX process.");
    try {
      var info = new IntPtr[6];
      int length;
      if (NtQueryInformationProcess(handle, 0, info, 48, out length) != 0)
        throw new InvalidOperationException("Could not locate the T3EX process parameters.");
      // Native 64-bit PEB.ProcessParameters and RTL_USER_PROCESS_PARAMETERS fields.
      long parameters = BitConverter.ToInt64(Read(handle, info[1].ToInt64() + 0x20, 8), 0);
      byte[] fields = Read(handle, parameters, 0x88);
      int directorySize = BitConverter.ToUInt16(fields, 0x38);
      long directoryAddress = BitConverter.ToInt64(fields, 0x40);
      long envAddress = BitConverter.ToInt64(fields, 0x80);
      string directory = Encoding.Unicode.GetString(Read(handle, directoryAddress, directorySize));
      var env = new StringBuilder();
      int page = Environment.SystemPageSize;
      while (env.Length < 1024 * 1024) {
        // Stay inside each mapped page until the double-NUL terminator.
        int lengthInPage = page - (int)(envAddress % page);
        byte[] bytes = Read(handle, envAddress, lengthInPage);
        for (int i = 0; i < bytes.Length; i += 2) {
          char value = (char)BitConverter.ToUInt16(bytes, i);
          bool end = value == '\0' && env.Length > 0 && env[env.Length - 1] == '\0';
          env.Append(value);
          if (end) return new T3DesktopLaunch { CommandLine = commandLine, Directory = directory, environment = env.ToString() };
        }
        envAddress += lengthInPage;
      }
      throw new InvalidOperationException("The T3EX environment block did not have a terminator.");
    } finally { CloseHandle(handle); }
  }

  public int Start(string executable) {
    var startup = new StartupInfo();
    startup.size = Marshal.SizeOf(typeof(StartupInfo));
    IntPtr env = Marshal.StringToHGlobalUni(environment);
    try {
      ProcessInfo launched;
      // DETACHED_PROCESS | CREATE_UNICODE_ENVIRONMENT. Preserve the native launch
      // settings while keeping the desktop out of the installer console.
      const int detachedUnicode = 0x008 | 0x400;
      if (!CreateProcessW(executable, new StringBuilder(CommandLine), IntPtr.Zero, IntPtr.Zero, false,
          detachedUnicode, env, Directory, ref startup, out launched))
        throw new InvalidOperationException("Windows could not restart T3EX (error " + Marshal.GetLastWin32Error() + ").");
      CloseHandle(launched.thread);
      CloseHandle(launched.process);
      return launched.pid;
    } finally { Marshal.FreeHGlobal(env); }
  }
}
'@
}
function Confirm-Operation {
  Write-Status 'scheduled' 'Waiting for confirmation in this PowerShell window.' 'confirm'
  Show-Step ("Operation: " + $plan.operation) Cyan
  Show-Step ("Archive to replace: " + $plan.archive) Cyan
  if ($plan.restoreSource) { Show-Step ("Restore from: " + $plan.restoreSource) Cyan }
  Show-Step ("Backup to create: " + $plan.backup) Cyan
  Show-Step ("Executable to restart: " + $plan.executable) Cyan
  Show-Step ("Working directory: " + $launch.Directory) Cyan
  Show-Step "1. Stage and verify the replacement archive." Cyan
  Show-Step "2. Close T3EX and wait for its backend to exit." Cyan
  Show-Step "3. Replace the archive and keep the previous one as a backup." Cyan
  Show-Step "4. Relaunch with the captured command line and environment, then verify the result." Cyan
  return (Read-Host 'Type YES to continue') -ceq 'YES'
}
$closed = $false
$installed = $false
$restarted = $false
$step = 'launch'
try {
  if (-not (Test-CurrentJob)) { exit 0 }
  Show-Step "T3 Orchestrator installer" Cyan
  if (-not $plan.offline) {
    $desktop = Get-Process -Id $plan.desktopPid
    $running = Get-CimInstance Win32_Process -Filter ("ProcessId=" + [int]$plan.desktopPid)
    if ($running.ExecutablePath -ne $plan.executable -or $desktop.MainWindowHandle -eq 0) {
      throw 'Could not identify the running T3EX desktop window.'
    }
    Initialize-DesktopLaunch
    $launch = [T3DesktopLaunch]::Capture($desktop.Id, $running.CommandLine)
    $step = 'confirm'
    if (-not (Confirm-Operation)) {
      if (Test-CurrentJob) { Write-Status 'cancelled' 'Archive operation cancelled.' $step }
      exit 0
    }
    $status = Get-Content -LiteralPath $plan.status -Raw | ConvertFrom-Json
    if (-not (Test-CurrentJob) -or $status.state -ne 'scheduled') {
      throw 'This installer attempt was superseded. Open the installer again.'
    }
  }
  $step = 'prepare'
  Write-Status 'scheduled' '[1/4] Preparing and verifying the archive.' $step
  if ($plan.prepareFile) {
    $previousMode = $env:ELECTRON_RUN_AS_NODE
    try {
      $env:ELECTRON_RUN_AS_NODE = '1'
      & $plan.executable $plan.prepareFile $PlanPath | Out-Host
      if ($LASTEXITCODE -ne 0) { throw 'Archive preparation failed. See the installer output.' }
    } finally { $env:ELECTRON_RUN_AS_NODE = $previousMode }
    $plan = [IO.File]::ReadAllText($PlanPath) | ConvertFrom-Json
  }
  if ((Get-Digest $plan.stage) -ne $plan.stagedHash) { throw 'The staged archive failed verification.' }
  $step = 'close'
  if (-not $plan.offline) {
    Write-Status 'scheduled' '[2/4] Waiting for T3EX and its backend to close.' $step
    if ($desktop.HasExited) { throw 'The confirmed T3EX process has already exited.' }
    if (-not $desktop.CloseMainWindow()) { throw 'T3EX did not accept the restart request.' }
    if (-not $desktop.WaitForExit(25000)) { throw 'T3EX did not exit. Close other windows or finish active work before retrying.' }
    $closed = $true
    $backend = Get-Process -Id $plan.backendPid -ErrorAction SilentlyContinue
    if ($backend -and -not $backend.WaitForExit(12000)) { throw 'The T3EX backend did not shut down.' }
  }
  if (-not (Test-CurrentJob)) { throw 'This install attempt has been superseded.' }
  $step = 'replace'
  Write-Status 'scheduled' '[3/4] Replacing the archive and keeping a rollback copy.' $step
  if ((Get-Digest $plan.archive) -ne $plan.originalHash) { throw 'T3EX changed after verification. The original archive was kept.' }
  if (Test-Path -LiteralPath $plan.backup) { throw 'The rollback path already exists.' }
  [IO.File]::Replace($plan.stage, $plan.archive, $plan.backup, $false)
  $installed = $true
  if ((Get-Digest $plan.archive) -ne $plan.stagedHash) { throw 'The installed archive failed verification.' }
  $step = 'verify'
  Write-Status 'installed' '[4/4] Restarting T3EX with its captured launch settings.' $step
  if (-not $plan.offline) {
    $launch.Start($plan.executable) | Out-Null
    $restarted = $true
    $deadline = [DateTime]::UtcNow.AddSeconds(35)
    do {
      Start-Sleep -Milliseconds 600
      $result = [IO.File]::ReadAllText($plan.status) | ConvertFrom-Json
    } while ($result.state -eq "installed" -and [DateTime]::UtcNow -lt $deadline)
    if ($result.state -eq "ready") { Show-Step $result.message Green }
    elseif ($result.state -eq "error") { Show-Step $result.message Red }
    else { Show-Step "Archive replaced. T3EX has not confirmed the result yet." Yellow }
  }
} catch {
  $message = $_.Exception.Message
  if ($installed -and -not $restarted) {
    try { Restore-Archive } catch { $message += ' Rollback needs attention. ' + $_.Exception.Message }
  }
  if (Test-CurrentJob) { Write-Status 'error' $message $step }
  if ($closed -and -not $restarted) {
    try { $launch.Start($plan.executable) | Out-Null } catch { Show-Step $_.Exception.Message Red }
  }
  exit 1
} finally {
  if (Test-Path -LiteralPath $plan.stage) { Remove-Item -LiteralPath $plan.stage -Force }
  if ($plan.token) { [IO.File]::Delete($PlanPath) }
  if (-not $plan.offline) {
    Write-Host "Press Enter to close this window."
    [Console]::ReadLine() | Out-Null
    # The job result is already persisted. A clean console exit lets Terminal
    # close its tab even when the installer reported a failure.
    exit 0
  }
}
