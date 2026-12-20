# Kadraj cursor helper.
# Stays running; for each "k" line on stdin it writes one JSON line describing the mouse cursor as it is now:
# { shown, hx, hy, w, h, png } with the picture as base64 PNG and the hotspot inside it. "q" ends it.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$src = @"
using System; using System.IO; using System.Drawing; using System.Drawing.Imaging; using System.Runtime.InteropServices;
public static class SnagCursor {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct CURSORINFO { public int cbSize; public int flags; public IntPtr hCursor; public POINT pt; }
  [StructLayout(LayoutKind.Sequential)] public struct ICONINFO { public bool fIcon; public int xHotspot; public int yHotspot; public IntPtr hbmMask; public IntPtr hbmColor; }
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSORINFO ci);
  [DllImport("user32.dll")] static extern IntPtr CopyIcon(IntPtr h);
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr h, out ICONINFO ii);
  [DllImport("user32.dll")] static extern bool DrawIconEx(IntPtr hdc, int x, int y, IntPtr h, int cx, int cy, int step, IntPtr brush, int flags);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  const int N = 128;
  static int[] Draw(IntPtr h, Color bg) {
    using (Bitmap b = new Bitmap(N, N, PixelFormat.Format32bppRgb)) {
      using (Graphics g = Graphics.FromImage(b)) {
        g.Clear(bg);
        IntPtr dc = g.GetHdc();
        DrawIconEx(dc, 0, 0, h, 0, 0, 0, IntPtr.Zero, 3);
        g.ReleaseHdc(dc);
      }
      BitmapData d = b.LockBits(new Rectangle(0, 0, N, N), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
      int[] px = new int[N * N];
      Marshal.Copy(d.Scan0, px, 0, px.Length);
      b.UnlockBits(d);
      return px;
    }
  }
  public static string Get() {
    CURSORINFO ci = new CURSORINFO(); ci.cbSize = Marshal.SizeOf(ci);
    if (!GetCursorInfo(ref ci) || (ci.flags & 1) == 0 || ci.hCursor == IntPtr.Zero) return "{\"shown\":false}";
    IntPtr h = CopyIcon(ci.hCursor);
    if (h == IntPtr.Zero) return "{\"shown\":false}";
    try {
      ICONINFO ii;
      GetIconInfo(h, out ii);
      if (ii.hbmMask != IntPtr.Zero) DeleteObject(ii.hbmMask);
      if (ii.hbmColor != IntPtr.Zero) DeleteObject(ii.hbmColor);
      // drawn once on black and once on white: the difference gives the transparency
      int[] k = Draw(h, Color.Black), w = Draw(h, Color.White);
      int[] outPx = new int[N * N];
      int maxX = -1, maxY = -1;
      for (int i = 0; i < N * N; i++) {
        int kr = (k[i] >> 16) & 255, kg = (k[i] >> 8) & 255, kb = k[i] & 255;
        int wr = (w[i] >> 16) & 255, wg = (w[i] >> 8) & 255, wb = w[i] & 255;
        int a = 255 - ((wr - kr) + (wg - kg) + (wb - kb)) / 3;
        int r, gg, bb;
        if (wr + wg + wb < kr + kg + kb - 60) { a = 255; r = gg = bb = 0; }   // inverting pixels (I-beam): draw them black
        else if (a <= 0) continue;
        else { a = Math.Min(255, a); r = Math.Min(255, kr * 255 / a); gg = Math.Min(255, kg * 255 / a); bb = Math.Min(255, kb * 255 / a); }
        outPx[i] = (a << 24) | (r << 16) | (gg << 8) | bb;
        int x = i % N, y = i / N;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
      if (maxX < 0) return "{\"shown\":false}";
      int W = maxX + 1, H = maxY + 1;
      using (Bitmap o = new Bitmap(W, H, PixelFormat.Format32bppArgb)) {
        BitmapData d = o.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
        for (int y = 0; y < H; y++) Marshal.Copy(outPx, y * N, d.Scan0 + y * d.Stride, W);
        o.UnlockBits(d);
        using (MemoryStream ms = new MemoryStream()) {
          o.Save(ms, ImageFormat.Png);
          return "{\"shown\":true,\"hx\":" + ii.xHotspot + ",\"hy\":" + ii.yHotspot + ",\"w\":" + W + ",\"h\":" + H +
            ",\"png\":\"" + Convert.ToBase64String(ms.ToArray()) + "\"}";
        }
      }
    } finally { DestroyIcon(h); }
  }
}
"@
Add-Type -TypeDefinition $src -ReferencedAssemblies System.Drawing
try { [SnagCursor]::SetProcessDpiAwarenessContext([IntPtr]-4) | Out-Null } catch { [SnagCursor]::SetProcessDPIAware() | Out-Null }
[Console]::Out.WriteLine('ready')
while ($true) {
  $l = [Console]::In.ReadLine()
  if ($l -eq $null -or $l -eq 'q') { break }
  try { $r = [SnagCursor]::Get() } catch { $r = '{"shown":false,"error":"' + ($_.Exception.Message -replace '["\\\r\n]', ' ') + '"}' }
  [Console]::Out.WriteLine($r)
}
