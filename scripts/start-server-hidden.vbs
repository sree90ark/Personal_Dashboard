' Launches the dashboard server with no visible console window.
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = "D:\Claude_Workspace\Learning\personal-dashboard"
shell.Run """node"" server.js", 0, False
