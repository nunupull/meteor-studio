Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
electronExe = scriptDir & "\node_modules\electron\dist\electron.exe"
If fso.FileExists(electronExe) Then
  WshShell.CurrentDirectory = scriptDir
  WshShell.Run """" & electronExe & """ .", 0, False
Else
  MsgBox "请先在项目目录运行 npm install 与 npm run build。", vbExclamation, "METEOR // TI"
End If
