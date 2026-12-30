' Nebula Player 启动器：双击即开免安装单文件版
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)
exe = base & "\dist\NebulaPlayer-Portable.exe"
If Not fso.FileExists(exe) Then exe = base & "\release\NebulaPlayer-Portable.exe"
If Not fso.FileExists(exe) Then exe = base & "\node_modules\electron\dist\electron.exe"
If Not fso.FileExists(exe) Then
  MsgBox "未找到 NebulaPlayer-Portable.exe", 16, "Nebula Player"
  WScript.Quit
End If
On Error Resume Next
sh.Environment("PROCESS").Remove "ELECTRON_RUN_AS_NODE"
On Error GoTo 0
sh.CurrentDirectory = fso.GetParentFolderName(exe)
sh.Run """" & exe & """", 0, False
