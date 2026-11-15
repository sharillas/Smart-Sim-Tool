@echo off
rem Smart Sim Tool - gera o instalador Windows sem instalar nada fora desta pasta.
rem O Node.js portatil, as caches e as dependencias ficam todos em .tools e node_modules, aqui ao lado.
setlocal
cd /d "%~dp0"
set "TOOLS=%~dp0.tools"
set "NODE_VER=v22.11.0"
set "NODE_DIR=%TOOLS%\node-%NODE_VER%-win-x64"
set "LOG=%~dp0build-log.txt"
echo Smart Sim Tool - gerar instalador (%DATE% %TIME%) > "%LOG%"

if exist "%NODE_DIR%\node.exe" goto :temnode
echo [1/3] A descarregar o Node.js %NODE_VER% para a pasta .tools ...
if not exist "%TOOLS%" mkdir "%TOOLS%"
curl.exe -L --fail -o "%TOOLS%\node.zip" "https://nodejs.org/dist/%NODE_VER%/node-%NODE_VER%-win-x64.zip" >> "%LOG%" 2>&1
if errorlevel 1 goto :erro
tar.exe -xf "%TOOLS%\node.zip" -C "%TOOLS%" >> "%LOG%" 2>&1
if errorlevel 1 goto :erro
del "%TOOLS%\node.zip"

:temnode
set "PATH=%NODE_DIR%;%PATH%"
set "npm_config_cache=%TOOLS%\npm-cache"
set "electron_config_cache=%TOOLS%\electron-cache"
set "ELECTRON_CACHE=%TOOLS%\electron-cache"
set "ELECTRON_BUILDER_CACHE=%TOOLS%\electron-builder-cache"

echo [2/3] A instalar as dependencias (alguns minutos na primeira vez) ...
echo. >> "%LOG%"
echo ==== npm install ==== >> "%LOG%"
call npm install >> "%LOG%" 2>&1
if errorlevel 1 goto :erro

echo [3/3] A gerar o instalador ...
echo. >> "%LOG%"
echo ==== npm run dist ==== >> "%LOG%"
call npm run dist >> "%LOG%" 2>&1
if errorlevel 1 goto :erro

echo.
echo Feito. O instalador esta na pasta "release".
start "" "%~dp0release"
pause
exit /b 0

:erro
echo.
echo Algo falhou. Os detalhes estao em build-log.txt, nesta pasta.
echo Diz ao Claude "falhou" e ele le o ficheiro e corrige.
pause
exit /b 1
