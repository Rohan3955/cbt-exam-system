@echo off
title 12th HSC CBT Exam System (Python version - sirf fallback)
cd /d "%~dp0"
echo ============================================================
echo   Ye purana Python wala version hai (sirf fallback).
echo   Normal use ke liye start.bat chalao - usme kuch install
echo   karne ki zaroorat nahi hai.
echo   Browser mein kholo:  http://localhost:8080
echo   Admin login: admin / admin
echo ============================================================
where py >nul 2>nul
if %errorlevel%==0 (
  py server.py
) else (
  python server.py
)
echo.
echo Agar upar "Python was not found" error aaya hai to Python
echo install karne ki zaroorat nahi - bas start.bat chalao.
pause
