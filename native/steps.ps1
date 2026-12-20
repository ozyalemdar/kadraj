# Kadraj Step Capture helper.
# Watches global mouse clicks; on each button press it immediately grabs the monitor under the cursor
# (before the clicked app redraws), then describes what was clicked with UI Automation.
# Writes one JSON line per click to stdout. Output folder: $env:KADRAJ_STEPDIR. Stop by killing the process.
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$src = @"
using System; using System.Text; using System.Threading; using System.Drawing; using System.Collections.Concurrent; using System.Runtime.InteropServices;
public class KadrajClick { public string Btn; public int X, Y, T; public Rectangle Mon; public Bitmap Shot; public IntPtr Root; public KadrajSteps.RECT Win; }
public static class KadrajSteps {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
  public static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
  // Clicks are grabbed on their own thread and queued, so none is lost while a previous one is being described.
  public static ConcurrentQueue<KadrajClick> Queue = new ConcurrentQueue<KadrajClick>();
  public static volatile bool Stopping = false;
  public static volatile bool Stopped = false;
  static void Grab(string btn) {
    try {
      KadrajClick c = new KadrajClick(); c.Btn = btn; c.T = Environment.TickCount;
      POINT p; GetCursorPos(out p); c.X = p.X; c.Y = p.Y;
      c.Mon = System.Windows.Forms.Screen.FromPoint(new Point(p.X, p.Y)).Bounds;
      c.Shot = new Bitmap(c.Mon.Width, c.Mon.Height);
      using (Graphics g = Graphics.FromImage(c.Shot)) g.CopyFromScreen(c.Mon.X, c.Mon.Y, 0, 0, c.Mon.Size);
      IntPtr h = WindowFromPoint(p); c.Root = GetAncestor(h, 2); if (c.Root == IntPtr.Zero) c.Root = h;
      if (DwmGetWindowAttribute(c.Root, 9, out c.Win, 16) != 0) GetWindowRect(c.Root, out c.Win);
      Queue.Enqueue(c);
    } catch { }
  }
  static void Watch() {
    bool pl = Down(1), pr = Down(2);
    while (!Stopping) {
      bool l = Down(1), r = Down(2);
      if (l && !pl) Grab("L"); else if (r && !pr) Grab("R");
      pl = l; pr = r;
      Thread.Sleep(5);
    }
    Stopped = true;
  }
  // closing stdin asks the helper to finish the queue and exit
  static void WaitForEnd() { try { while (Console.In.Read() >= 0) { } } catch { } Stopping = true; }
  public static void Start() {
    Thread a = new Thread(Watch); a.IsBackground = true; a.Priority = ThreadPriority.AboveNormal; a.Start();
    Thread b = new Thread(WaitForEnd); b.IsBackground = true; b.Start();
  }
}
"@
Add-Type -TypeDefinition $src -ReferencedAssemblies System.Drawing, System.Windows.Forms, System.Core
try { [KadrajSteps]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null } catch { [KadrajSteps]::SetProcessDPIAware() | Out-Null }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$uia = $true
try { Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase } catch { $uia = $false }

$dir = $env:KADRAJ_STEPDIR
$n = 0

function Describe-Click($c) {
  $t0 = [Environment]::TickCount
  $p = New-Object KadrajSteps+POINT
  $p.X = $c.X; $p.Y = $c.Y
  $b = $c.Mon; $r = $c.Win; $root = $c.Root; $bmp = $c.Shot; $btn = $c.Btn
  $script:n++
  $file = Join-Path $dir ('step_{0:D3}.png' -f $script:n)
  $procId = [uint32]0
  [KadrajSteps]::GetWindowThreadProcessId($root, [ref]$procId) | Out-Null
  $sb = New-Object System.Text.StringBuilder 512
  [KadrajSteps]::GetWindowText($root, $sb, 512) | Out-Null
  $appName = ''
  try { $appName = (Get-Process -Id $procId -ErrorAction Stop).MainModule.FileVersionInfo.FileDescription } catch { }
  $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  # 3) what was clicked (UI Automation)
  $name = ''; $ctype = ''; $parentName = ''
  if ($uia) {
    try {
      $wpt = New-Object System.Windows.Point $p.X, $p.Y
      $el = [System.Windows.Automation.AutomationElement]::FromPoint($wpt)
      # Chromium-based apps build their accessibility tree only after the first UIA request: keep asking for a moment
      $try = 0
      while ($try -lt 6 -and $el -ne $null -and [string]::IsNullOrWhiteSpace($el.Current.Name) -and $el.Current.ControlType.ProgrammaticName -match 'Pane|Document|Window') {
        $try++
        Start-Sleep -Milliseconds 250
        $el2 = [System.Windows.Automation.AutomationElement]::FromPoint($wpt)
        if ($el2 -ne $null) { $el = $el2 }
      }
      if ($el -ne $null) {
        $name = $el.Current.Name
        $ctype = $el.Current.ControlType.ProgrammaticName
        if ([string]::IsNullOrWhiteSpace($name) -or $ctype -eq 'ControlType.Text' -or $ctype -eq 'ControlType.Image') {
          $par = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($el)
          if ($par -ne $null) {
            $pt = $par.Current.ControlType.ProgrammaticName
            if ($pt -match 'Button|MenuItem|TabItem|Hyperlink|ListItem|TreeItem|CheckBox|RadioButton|ComboBox|SplitButton|DataItem') {
              if (-not [string]::IsNullOrWhiteSpace($par.Current.Name)) { $name = $par.Current.Name }
              $ctype = $pt
            }
          }
        }
      }
    } catch { }
  }
  $o = [ordered]@{
    i = $script:n; file = $file; btn = $btn; t = $c.T
    x = $p.X; y = $p.Y
    mon = @{ x = $b.X; y = $b.Y; w = $b.Width; h = $b.Height }
    win = @{ x = $r.Left; y = $r.Top; w = $r.Right - $r.Left; h = $r.Bottom - $r.Top }
    title = $sb.ToString(); app = $appName; pid = $procId; hwnd = $root.ToInt64()
    name = $name; ctype = $ctype; ms = [Environment]::TickCount - $t0
  }
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress))
}

# load UI Automation up front so the first click is described quickly
if ($uia) { try { [void][System.Windows.Automation.AutomationElement]::RootElement.Current.Name } catch { } }
[KadrajSteps]::Start()
[Console]::Out.WriteLine('{"ready":true}')
$c = $null
while ($true) {
  if ([KadrajSteps]::Queue.TryDequeue([ref]$c)) { Describe-Click $c }
  elseif ([KadrajSteps]::Stopped -and [KadrajSteps]::Queue.IsEmpty) { break }
  else { Start-Sleep -Milliseconds 15 }
}
