# Installe le runner GitHub de déploiement sur le serveur Windows (une fois). Voir docs/RUNBOOK.md §9.
# PowerShell administrateur, avec le compte qui fait tourner Docker Desktop :
#   .\installer-runner.ps1 -Jeton <jeton>
# Jeton : GitHub > dépôt > Settings > Actions > Runners > New self-hosted runner (valable 1 heure).
param(
    [Parameter(Mandatory = $true)][string]$Jeton,
    [string]$Compte = "$env:USERDOMAIN\$env:USERNAME",
    [string]$Dossier = 'E:\reporting-rh',
    [string]$DossierRunner = 'E:\actions-runner-reporting-rh',
    [string]$Depot = 'DSI-CFAO-MOBILITY/reporting-rh-app',
    [string]$Nom = 'reporting-rh-015'
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw 'Lancer ce script dans un PowerShell administrateur' }
if (-not (Test-Path "$Dossier\.env")) { throw "$Dossier\.env absent : le préparer d'abord" }
docker version --format '{{.Server.Version}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'docker ne répond pas avec ce compte : démarrer Docker Desktop' }

# Dépôt public : la PR d'un inconnu pourrait viser ce runner, donc le serveur. Sans compte, un dépôt privé répond 404.
$code = curl.exe -s -o NUL -w '%{http_code}' --max-time 30 "https://api.github.com/repos/$Depot"
if ($code -ne '404') { throw "$Depot doit être privé avant d'installer le runner (réponse de GitHub : $code)" }

# Mots de passe et sauvegardes de la paie : ce compte, le système et les administrateurs seulement.
icacls $Dossier /inheritance:r /grant:r "${Compte}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /Q
if ($LASTEXITCODE -ne 0) { throw "Droits de $Dossier non appliqués" }

$version = Invoke-RestMethod -UseBasicParsing 'https://api.github.com/repos/actions/runner/releases/latest'
$archive = $version.assets | Where-Object { $_.name -match '^actions-runner-win-x64-[\d.]+\.zip$' } | Select-Object -First 1
if (-not $archive) { throw "Archive win-x64 introuvable dans la version $($version.tag_name)" }
if ($version.body -notmatch '<!-- BEGIN SHA win-x64 -->([0-9a-f]{64})<!-- END SHA win-x64 -->') { throw 'Empreinte du runner introuvable' }
$empreinte = $Matches[1]
New-Item -ItemType Directory -Force $DossierRunner | Out-Null
$zip = Join-Path $DossierRunner $archive.name
Write-Host "Téléchargement de $($archive.name) (GitHub est lent depuis ce serveur : patienter)"
curl.exe -fL --retry 3 -o $zip $archive.browser_download_url
if ($LASTEXITCODE -ne 0) { throw 'Téléchargement du runner en échec' }
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $empreinte) { throw "Empreinte incorrecte pour $($archive.name)" }
Expand-Archive -Path $zip -DestinationPath $DossierRunner -Force
Remove-Item $zip

$secret = (New-Object Management.Automation.PSCredential $Compte, (
        Read-Host -AsSecureString "Mot de passe de $Compte (pour le service du runner)")).GetNetworkCredential().Password
Push-Location $DossierRunner
try {
    .\config.cmd --unattended --replace --url "https://github.com/$Depot" --token $Jeton --name $Nom --labels $Nom `
        --work _work --runasservice --windowslogonaccount $Compte --windowslogonpassword $secret
    if ($LASTEXITCODE -ne 0) { throw "config.cmd en échec (code $LASTEXITCODE)" }
} finally { $secret = $null; Pop-Location }

$service = Get-Service 'actions.runner.*' | Where-Object { $_.Name -like "*$Nom" }
if ($service.Status -ne 'Running') { throw 'Service du runner absent ou arrêté' }
Write-Host "Runner $Nom installé. Il doit apparaître « Idle » dans Settings > Actions > Runners."
