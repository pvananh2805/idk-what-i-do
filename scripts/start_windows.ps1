$ErrorActionPreference = "Stop"
Write-Host "Starting Football AI Lab 2D (local offline mode)..." -ForegroundColor Cyan

if (-not (Test-Path "node_modules")) {
    Write-Host "Installing dependencies..." -ForegroundColor Yellow
    npm install
}

if (-not (Test-Path "dist/index.html")) {
    Write-Host "Building frontend..." -ForegroundColor Yellow
    npm run build
}

$env:NODE_ENV = "production"
Write-Host "Launching at http://localhost:3000" -ForegroundColor Green
npm start
