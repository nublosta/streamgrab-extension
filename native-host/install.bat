@echo off
setlocal EnableDelayedExpansion

set "EXT_ID=%~1"
if "!EXT_ID!"=="" (
  set /p "EXT_ID=Enter Extension ID (from chrome://extensions or vivaldi://extensions): "
  set "INTERACTIVE=1"
)
set "EXT_ID=!EXT_ID: =!"
if "!EXT_ID!"=="" (
  echo ERROR: Extension ID is required.
  if defined INTERACTIVE pause
  exit /b 1
)

set "HOST_DIR=%~dp0"
if "!HOST_DIR:~-1!"=="\" set "HOST_DIR=!HOST_DIR:~0,-1!"
set "BAT_PATH=!HOST_DIR!\host.bat"
set "JSON_PATH=!HOST_DIR!\com.streamgrab.host.json"
set "BAT_JSON=!BAT_PATH:\=\\!"

> "!JSON_PATH!" (
  echo {
  echo   "name": "com.streamgrab.host",
  echo   "description": "StreamGrab yt-dlp native host",
  echo   "path": "!BAT_JSON!",
  echo   "type": "stdio",
  echo   "allowed_origins": ["chrome-extension://!EXT_ID!/"]
  echo }
)

reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.streamgrab.host" /ve /t REG_SZ /d "!JSON_PATH!" /f >nul
if errorlevel 1 (
  echo ERROR: Failed to register the native messaging host.
  if defined INTERACTIVE pause
  exit /b 1
)

echo.
echo Native messaging host registered.
echo   Manifest: !JSON_PATH!
echo   Host:     !BAT_PATH!
echo Reload the extension in chrome://extensions or vivaldi://extensions, then use the Download button.
if defined INTERACTIVE pause
exit /b 0
