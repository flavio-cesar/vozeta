' Liga o painel sem janela quando o Windows entra e liga de novo se ele cair.
' O registro fica em programa\painel.log. Para abrir a tela, use Abrir Painel.bat.
' Se o painel ja estiver aberto por outro caminho, espera e confere a cada minuto.
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
pasta = fs.GetParentFolderName(WScript.ScriptFullName) & "\programa"
extra = ""
For Each a In WScript.Arguments
  extra = extra & " """ & a & """"
Next
sh.CurrentDirectory = pasta
registro = pasta & "\painel.log"
Do
  exe = ""
  For Each f In fs.GetFolder(pasta).Files
    If LCase(fs.GetExtensionName(f.Name)) = "exe" And exe = "" Then exe = f.Name
  Next
  If exe <> "" Then
    If fs.FileExists(registro) Then
      If fs.GetFile(registro).Size > 2000000 Then fs.CopyFile registro, pasta & "\painel-anterior.log", True : fs.DeleteFile registro
    End If
    antes = Now
    sh.Run "cmd /c """".\" & exe & """ -sem-navegador" & extra & " >> painel.log 2>&1""", 0, True
    If DateDiff("s", antes, Now) > 60 Then WScript.Sleep 5000 Else WScript.Sleep 60000
  Else
    WScript.Sleep 60000
  End If
Loop
