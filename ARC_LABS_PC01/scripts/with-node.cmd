@echo off
rem Runs a command with Node.js on PATH. Uses the system Node.js when present,
rem otherwise the portable copy in .tools\node (no installation required).
rem Usage:  scripts\with-node.cmd npm run build
setlocal
set "ROOT=%~dp0.."
where node >nul 2>nul
if errorlevel 1 goto portable
goto run

:portable
if not exist "%ROOT%\.tools\node\node.exe" goto missing
set "PATH=%ROOT%\.tools\node;%PATH%"
goto run

:missing
echo Node.js bulunamadi. Node.js 22.12 veya daha yenisini kurun ya da tasinabilir
echo surumu %ROOT%\.tools\node klasorune cikarin. Ayrintilar: README.md
exit /b 1

:run
set ELECTRON_RUN_AS_NODE=
cd /d "%ROOT%"
call %*
exit /b %errorlevel%
