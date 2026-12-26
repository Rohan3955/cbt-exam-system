@echo off
title 12th HSC CBT Exam System
cd /d "%~dp0"

rem ---------------------------------------------------------------
rem  NO INSTALL NEEDED: ye Windows ke built-in PowerShell se chalta
rem  hai. Python / Node install karne ki zaroorat NAHI hai.
rem
rem  Students dusre PC se connect kar sakein, iske liye server ko
rem  ek baar Admin permission chahiye. Isliye UAC popup aayega -
rem  "Yes" dabana. Agar "No" dabaya to site sirf isi PC par
rem  (localhost) chalegi.
rem ---------------------------------------------------------------

if "%~1"=="elevated" goto run

net session >nul 2>nul
if %errorlevel%==0 goto run

echo Students dusre PC se connect kar sakein, iske liye Admin permission manga ja raha hai.
echo UAC popup mein "Yes" dabao...
set "BATPATH=%~f0"
powershell -NoProfile -Command "try { Start-Process -FilePath $env:BATPATH -ArgumentList 'elevated' -Verb RunAs -ErrorAction Stop } catch { exit 1 }"
if %errorlevel%==0 exit /b

echo.
echo Admin permission nahi mili - site sirf isi PC par chalegi (localhost).
echo Dusre PC ke liye start.bat par right-click karke "Run as administrator" chalao.
echo.

:run
rem Firewall rule (admin ho tabhi lagega) taaki phone / dusre PC se
rem site khule, chahe Allow-access popup miss ho gaya ho.
net session >nul 2>nul
if %errorlevel%==0 (
    netsh advfirewall firewall delete rule name="12th HSC CBT Exam 8080" >nul 2>nul
    netsh advfirewall firewall add rule name="12th HSC CBT Exam 8080" dir=in action=allow protocol=TCP localport=8080 profile=any >nul 2>nul
)

echo ============================================================
echo   12th HSC CBT Exam System shuru ho raha hai...
echo   Browser mein kholo:  http://localhost:8080
echo   Admin login: admin / admin
echo   Band karne ke liye is window mein Ctrl+C dabao
echo   Exam ke time ye black window BAND MAT KARO
echo ============================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
echo.
echo Server band ho gaya hai.
pause
