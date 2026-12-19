# PUBLICAR.ps1 - Publicación de Asistente Maruz en GitHub (inversoramaruzsas/Asistente) y Cloudflare Workers
#
# Uso en PowerShell dentro de esta carpeta:
#   .\PUBLICAR.ps1                 -> Sube a GitHub (inversoramaruzsas/Asistente) y despliega en Cloudflare Workers
#   .\PUBLICAR.ps1 -SoloGitHub     -> Solo sube a GitHub (inversoramaruzsas/Asistente + GitHub Pages)
#   .\PUBLICAR.ps1 -SoloCloudflare -> Solo despliega en Cloudflare Workers (incluye Workers AI nativo)
param(
  [switch]$SoloGitHub,
  [switch]$SoloCloudflare
)
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$git = "git"
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { $git = "C:\Program Files\Git\cmd\git.exe" }

$repoUrl = "https://github.com/inversoramaruzsas/Asistente.git"
& $git config --local credential.useHttpPath true

$remotes = & $git remote
if ($remotes -contains "origin") { & $git remote set-url origin $repoUrl } else { & $git remote add origin $repoUrl }

$doGit = (-not $SoloCloudflare) -or $SoloGitHub
$doCf  = (-not $SoloGitHub) -or $SoloCloudflare

if ($doGit) {
  & $git add -A
  if (& $git status --porcelain) {
    & $git commit -m "Actualización Asistente Comercial Maruz (IA + memoria por cliente)"
  }
  Write-Host "`n== [1] GitHub Inversora Maruz: $repoUrl ==" -ForegroundColor Cyan
  & $git push -u origin main
}

if ($doCf) {
  Write-Host "`n== [2] Cloudflare Workers (asistente-maruz + Workers AI) ==" -ForegroundColor Cyan
  if (-not (Get-Command npx -ErrorAction SilentlyContinue)) {
    Write-Host "Node.js (npx) no está instalado en este equipo." -ForegroundColor Yellow
    Write-Host "Opciones rápidas:" -ForegroundColor White
    Write-Host "  A) Panel web: https://dash.cloudflare.com -> Workers & Pages -> Create -> Import a repository -> inversoramaruzsas/Asistente" -ForegroundColor Green
    Write-Host "  B) CLI local: instala Node.js LTS y ejecuta '.\PUBLICAR.ps1 -SoloCloudflare'." -ForegroundColor Cyan
  } else {
    npx --yes wrangler@latest deploy
  }
}

Write-Host "`nPublicación completada." -ForegroundColor Green
