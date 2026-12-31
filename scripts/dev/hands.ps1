# A mouse and a keyboard for tests: reads one PowerShell line at a time from standard input and answers with one line.
Add-Type -AssemblyName System.Drawing,System.Windows.Forms
Add-Type @"
using System;using System.Runtime.InteropServices;using System.Text;
public class U{
[StructLayout(LayoutKind.Sequential)]public struct P{public int x,y;}
[StructLayout(LayoutKind.Sequential)]public struct R{public int l,t,r,b;}
[DllImport("user32.dll")]public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
[DllImport("user32.dll")]public static extern IntPtr WindowFromPoint(P p);
[DllImport("user32.dll")]public static extern IntPtr GetAncestor(IntPtr h,uint f);
[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")]public static extern void mouse_event(uint f,int x,int y,int d,IntPtr e);
[DllImport("user32.dll")]public static extern void keybd_event(byte v,byte s,uint f,IntPtr e);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetClassName(IntPtr h,StringBuilder s,int n);
[DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr FindWindowEx(IntPtr p,IntPtr a,string c,string t);
[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out R r);
[DllImport("user32.dll")]public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")]public static extern bool SystemParametersInfo(uint a,uint b,ref R r,uint c);
[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);
}
"@
[void][U]::SetProcessDpiAwarenessContext([IntPtr](-4))
function Name($h){$s=New-Object Text.StringBuilder 200;[void][U]::GetClassName($h,$s,200);$q=0;[void][U]::GetWindowThreadProcessId($h,[ref]$q);"$s/$((Get-Process -Id $q -EA SilentlyContinue).ProcessName)"}
function At($x,$y){$p=New-Object U+P;$p.x=$x;$p.y=$y;Name ([U]::GetAncestor([U]::WindowFromPoint($p),2))}
function Fg(){Name ([U]::GetForegroundWindow())}
function Move-To($x,$y){[void][U]::SetCursorPos($x,$y)}
function Click($x,$y){[void][U]::SetCursorPos($x,$y);Start-Sleep -m 60;[U]::mouse_event(2,0,0,0,[IntPtr]::Zero);Start-Sleep -m 40;[U]::mouse_event(4,0,0,0,[IntPtr]::Zero)}
function RightClick($x,$y){[void][U]::SetCursorPos($x,$y);Start-Sleep -m 60;[U]::mouse_event(8,0,0,0,[IntPtr]::Zero);Start-Sleep -m 40;[U]::mouse_event(16,0,0,0,[IntPtr]::Zero)}
function Key($v){[U]::keybd_event($v,0,0,[IntPtr]::Zero);Start-Sleep -m 20;[U]::keybd_event($v,0,2,[IntPtr]::Zero)}
function Shot($out,$x=0,$y=0,$w=1920,$h=1080){$b=New-Object Drawing.Bitmap $w,$h;$g=[Drawing.Graphics]::FromImage($b);$g.CopyFromScreen($x,$y,0,0,$b.Size);$b.Save($out,[Drawing.Imaging.ImageFormat]::Png);$g.Dispose();$b.Dispose()}
function Chord($codes){foreach($v in $codes){[U]::keybd_event($v,0,0,[IntPtr]::Zero)};Start-Sleep -m 30;[array]::Reverse($codes);foreach($v in $codes){[U]::keybd_event($v,0,2,[IntPtr]::Zero)}}
function Pixel($x,$y){$b=New-Object Drawing.Bitmap 1,1;$g=[Drawing.Graphics]::FromImage($b);$g.CopyFromScreen($x,$y,0,0,$b.Size);$c=$b.GetPixel(0,0);$g.Dispose();$b.Dispose();"$($c.R),$($c.G),$($c.B)"}
function WorkBottom(){[System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea.Bottom}
function Fresh-WorkBottom(){$r=New-Object U+R;[void][U]::SystemParametersInfo(0x30,0,[ref]$r,0);$r.b}
$script:cover=$null
# A plain window over the whole monitor, as a video player makes one.
function Cover(){$f=New-Object Windows.Forms.Form;$f.FormBorderStyle='None';$f.StartPosition='Manual';$f.Bounds=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$f.BackColor=[Drawing.Color]::FromArgb(10,120,200);$f.ShowInTaskbar=$false;$f.Text='SuperBar test';$f.Show();$f.Activate();[void][U]::SetForegroundWindow($f.Handle);$script:cover=$f;for($i=0;$i -lt 20;$i++){[Windows.Forms.Application]::DoEvents();Start-Sleep -m 50}}
function Uncover(){if($script:cover){$script:cover.Close();$script:cover.Dispose();$script:cover=$null};[Windows.Forms.Application]::DoEvents()}
[Console]::Out.WriteLine('ready')
while(($line=[Console]::In.ReadLine()) -ne $null){
  try{$answer=(Invoke-Expression $line | Out-String).Trim() -replace '\s*\r?\n\s*',' '}catch{$answer="error: $($_.Exception.Message)"}
  [Console]::Out.WriteLine($answer)
}
Uncover
