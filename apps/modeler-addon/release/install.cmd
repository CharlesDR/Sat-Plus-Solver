@echo off
setlocal
rem BagelSolve installer. Drop your Satisfactory Modeler folder on this file, or run it and
rem paste the folder's path. If this folder sits inside the Modeler folder, it finds it itself.
set "M=%~1"
if not defined M if exist "%~dp0..\modeler.jar" for %%I in ("%~dp0..") do set "M=%%~fI"
if not defined M set /p "M=Satisfactory Modeler folder (the one with modeler.jar): "
if not defined M goto fail
set "M=%M:"=%"
if not exist "%M%\modeler.jar" (
  echo No modeler.jar in "%M%". Pick the Satisfactory Modeler folder.
  goto fail
)
tasklist /fi "imagename eq satisfactory_modeler.exe" | find /i "satisfactory_modeler.exe" >nul && (
  echo Close Satisfactory Modeler first, then run this again.
  goto fail
)
echo Installing BagelSolve into "%M%"...
robocopy "%~dp0files" "%M%" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 (
  echo Copying the files failed.
  goto fail
)
"%M%\app\optimal-solve\node.exe" "%M%\app\optimal-solve\install.mjs" "%M%" || goto fail
pause
exit /b 0
:fail
pause
exit /b 1
