@echo off
node "%~dp0web\scripts\dev.mjs" %*
if errorlevel 1 pause
