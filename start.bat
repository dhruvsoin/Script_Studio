@echo off
title Script Studio Server
echo =========================================
echo       Starting Script Studio...
echo =========================================
echo.
echo The app will open in your default browser shortly.
echo Leave this window open while using the app.
echo To stop the server, close this window or press Ctrl+C.
echo.

:: Launch the browser in the background (waits 2 seconds for server to start)
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:5000"

:: Start the flask server
uv run flask --app app run
