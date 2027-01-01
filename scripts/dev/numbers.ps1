# What numbercheck.mjs needs on top of hands.ps1, which loads it: little apps, a look at Start, and a keyboard hook that
# tells which of our own keys got past SuperBar. It keeps those from doing anything and never notes a key of the user.
Add-Type -ReferencedAssemblies System.Windows.Forms @"
using System;using System.Collections.Generic;using System.Diagnostics;using System.Runtime.InteropServices;using System.Text;using System.Threading;using System.Windows.Forms;
public class Spy{
 delegate IntPtr Proc(int c,IntPtr w,IntPtr l);
 [StructLayout(LayoutKind.Sequential)]struct K{public uint vk,scan,flags,time;public IntPtr extra;}
 [DllImport("user32.dll")]static extern IntPtr SetWindowsHookEx(int i,Proc p,IntPtr m,uint t);
 [DllImport("user32.dll")]static extern bool UnhookWindowsHookEx(IntPtr h);
 [DllImport("user32.dll")]static extern IntPtr CallNextHookEx(IntPtr h,int c,IntPtr w,IntPtr l);
 [DllImport("kernel32.dll")]static extern uint GetCurrentThreadId();
 [DllImport("user32.dll")]static extern bool PostThreadMessage(uint t,uint m,IntPtr w,IntPtr l);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)]static extern IntPtr GetModuleHandle(string n);
 Proc keep;IntPtr hook;uint id;Thread thread;List<uint> seen=new List<uint>();public uint[] Stop=new uint[0];
 IntPtr On(int c,IntPtr w,IntPtr l){
  K k=(K)Marshal.PtrToStructure(l,typeof(K));
  if(c==0&&(k.flags&0x10)!=0){bool down=((int)w&1)==0;if(down)lock(seen)seen.Add(k.vk);if(Array.IndexOf(Stop,k.vk)>=0){if(down)Mask();return (IntPtr)1;}}
  return CallNextHookEx(hook,c,w,l);}
 /// Win comes up after a key nobody saw, and would open Start.
 static void Mask(){N.Down(0xE8);N.Up(0xE8);}
 public void Start(){keep=On;var ready=new ManualResetEvent(false);thread=new Thread(()=>{id=GetCurrentThreadId();hook=SetWindowsHookEx(13,keep,GetModuleHandle(null),0);Application.DoEvents();ready.Set();Application.Run();UnhookWindowsHookEx(hook);});thread.IsBackground=true;thread.Start();ready.WaitOne();}
 public void End(){PostThreadMessage(id,0x12,IntPtr.Zero,IntPtr.Zero);thread.Join(2000);}
 public string Take(){lock(seen){var s=string.Join(" ",seen);seen.Clear();return s.Length==0?"none":s;}}
}
[ComImport,Guid("2246EA2D-CAEA-4444-A3C4-6DE827E44313"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]public interface IAppVisibility{[PreserveSig]int OnMonitor(IntPtr m,out int mode);[PreserveSig]int IsLauncherVisible(out bool v);}
[ComImport,Guid("7E5FE3D9-985F-4908-91F9-EE19F9FD1514")]public class AppVisibility{}
public class N{
 delegate bool Each(IntPtr h,IntPtr l);
 [DllImport("user32.dll")]static extern bool EnumWindows(Each e,IntPtr l);
 [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")]static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern IntPtr FindWindowEx(IntPtr p,IntPtr a,string c,string t);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,StringBuilder s);
 [DllImport("user32.dll")]static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
 [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 [DllImport("user32.dll")]static extern void keybd_event(byte v,byte s,uint f,IntPtr e);
 static IAppVisibility look=(IAppVisibility)new AppVisibility();
 static string Title(IntPtr h){var s=new StringBuilder(200);GetWindowText(h,s,200);return s.ToString();}
 public static string Front(){return Title(GetForegroundWindow())+"#"+GetForegroundWindow();}
 /// How many windows have this title, and how many of them are minimised.
 public static string Count(string t){int n=0,m=0;EnumWindows((h,l)=>{if(IsWindowVisible(h)&&Title(h)==t){n++;if(IsIconic(h))m++;}return true;},IntPtr.Zero);return n+" "+m;}
 /// What is typed into the app in front.
 public static string Text(){var s=new StringBuilder(500);var e=FindWindowEx(GetForegroundWindow(),IntPtr.Zero,null,null);SendMessage(e,0x0D,(IntPtr)500,s);return "<"+s+">";}
 public static bool StartOpen(){bool v;look.IsLauncherVisible(out v);return v;}
 /// Whether Start shows up at any time in the next ms.
 public static bool StartWithin(int ms){var w=Stopwatch.StartNew();do{if(StartOpen())return true;Thread.Sleep(5);}while(w.ElapsedMilliseconds<ms);return false;}
 public static void Down(int k){keybd_event((byte)k,0,k==0x5B?1u:0u,IntPtr.Zero);}
 public static void Up(int k){keybd_event((byte)k,0,k==0x5B?3u:2u,IntPtr.Zero);}
 public static void Scan(int s,bool up){keybd_event(0,(byte)s,up?10u:8u,IntPtr.Zero);}
 /// Milliseconds a key press takes until every hook has seen it: the middle, the 99th of 100, the worst.
 public static string Time(int key,int n){var t=new List<double>();for(int i=0;i<n;i++){var w=Stopwatch.StartNew();Down(key);t.Add(w.Elapsed.TotalMilliseconds);Up(key);Thread.Sleep(2);}t.Sort();return string.Format(System.Globalization.CultureInfo.InvariantCulture,"{0:F3} {1:F3} {2:F3}",t[n/2],t[n*99/100],t[n-1]);}
 public static string Shell(uint pid,uint m,int w){IntPtr h=IntPtr.Zero;uint p;do{h=FindWindowEx(IntPtr.Zero,h,"SuperBar.Shell",null);GetWindowThreadProcessId(h,out p);}while(h!=IntPtr.Zero&&p!=pid);return h!=IntPtr.Zero&&PostMessage(h,m,(IntPtr)w,IntPtr.Zero)?"sent":"no window";}
}
"@
# Win and the other keys down, then the last one pressed `times` times, then everything up again.
function Win($keys,$times=1,$pause=60){$held=@(0x5B)+@($keys|Select-Object -SkipLast 1);$last=@($keys)[-1];foreach($k in $held){[N]::Down($k)};Start-Sleep -m 15;for($i=0;$i -lt $times;$i++){[N]::Down($last);Start-Sleep -m 15;[N]::Up($last);if($i -lt $times-1){Start-Sleep -m $pause}};[array]::Reverse($held);foreach($k in $held){[N]::Up($k)}}
# A window with a text field and nothing else, as an exe of its own for every name. `fr` types on a French keyboard.
function Make-Apps($folder,$count){[void](New-Item $folder -ItemType Directory -Force);$first=Join-Path $folder 'App01.exe'
Add-Type -OutputType WindowsApplication -OutputAssembly $first -ReferencedAssemblies System.Windows.Forms,System.Drawing @'
using System;using System.Drawing;using System.Runtime.InteropServices;using System.Windows.Forms;
static class P{[DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern IntPtr LoadKeyboardLayout(string n,uint f);[DllImport("user32.dll")]static extern bool UnloadKeyboardLayout(IntPtr h);[DllImport("user32.dll")]static extern IntPtr ActivateKeyboardLayout(IntPtr h,uint f);
[STAThread]static void Main(string[] a){IntPtr fr=a.Length>0?LoadKeyboardLayout("0000040C",0x80):IntPtr.Zero;var f=new Form{Text=System.IO.Path.GetFileNameWithoutExtension(Application.ExecutablePath),ClientSize=new Size(360,160),StartPosition=FormStartPosition.WindowsDefaultLocation};f.Controls.Add(new TextBox{Multiline=true,Dock=DockStyle.Fill});if(fr!=IntPtr.Zero)f.Shown+=(o,e)=>ActivateKeyboardLayout(fr,0);Application.Run(f);if(fr!=IntPtr.Zero)UnloadKeyboardLayout(fr);}}
'@
2..$count|ForEach-Object{Copy-Item $first (Join-Path $folder ('App{0:d2}.exe' -f $_)) -Force}}
function End-Apps($folder){Get-Process App* -EA SilentlyContinue|Where-Object{$_.Path -and (Split-Path $_.Path) -eq $folder}|ForEach-Object{[void]$_.CloseMainWindow();if(-not $_.WaitForExit(700)){$_.Kill()}}}
function Desktops(){$k='HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\VirtualDesktops';$p=Get-ItemProperty $k;"$($p.VirtualDesktopIDs.Length/16) $(if($p.CurrentVirtualDesktop){[BitConverter]::ToString($p.CurrentVirtualDesktop)})"}
