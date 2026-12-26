@echo off
title Football AI Lab 2D
echo Starting Football AI Lab 2D (local offline mode)...
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
set NODE_ENV=production
if not exist dist\index.html (
  echo Building frontend...
  call npm run build
)
echo Launching at http://localhost:3000
call npm start
