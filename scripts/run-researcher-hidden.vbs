' Runs the overnight researcher with no visible console window.
' Safe to run even when the server is up: the researcher is a standalone
' script and the server re-reads the JSON files on every request.
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = "D:\Claude_Workspace\Learning\personal-dashboard"
shell.Run """node"" researcher\index.js", 0, True
