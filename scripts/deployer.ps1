# Met une version publiée en service sur un serveur Windows (Docker Desktop).
# Lancé par .github/workflows/deploiement.yml ; à la main, depuis un clone placé sur le tag voulu :
#   .\scripts\deployer.ps1 -Version v1.1.0 -ApiImage ghcr.io/...-api@sha256:... -WebImage ghcr.io/...-web@sha256:... -HttpsImage ghcr.io/...-https@sha256:...
# L'application est arrêtée, la base sauvegardée, puis la nouvelle version démarrée et vérifiée. En cas d'échec,
# la version précédente est remise, avec la base d'avant si une migration est passée. Voir docs/RUNBOOK.md §9.
param(
    [Parameter(Mandatory = $true)][ValidatePattern('^v\d+\.\d+\.\d+$')][string]$Version,
    [Parameter(Mandatory = $true)][ValidatePattern('^\S+@sha256:[0-9a-f]{64}$')][string]$ApiImage,
    [Parameter(Mandatory = $true)][ValidatePattern('^\S+@sha256:[0-9a-f]{64}$')][string]$WebImage,
    [Parameter(Mandatory = $true)][ValidatePattern('^\S+@sha256:[0-9a-f]{64}$')][string]$HttpsImage,
    [string]$Dossier = 'E:\reporting-rh'
)
# Docker écrit sa progression sur stderr : seules les commandes PowerShell s'arrêtent d'elles-mêmes,
# le code retour de docker est contrôlé à chaque appel.
$ErrorActionPreference = 'Continue'
$PSDefaultParameterValues = @{ '*:ErrorAction' = 'Stop' }

$source = Split-Path $PSScriptRoot
$precedent = Join-Path $Dossier '.precedent'
$fichiers = 'docker-compose.yml', 'Caddyfile', 'scripts', 'docker-compose.override.yml'

function Write-Etape($texte) { Write-Host "$(Get-Date -Format 'HH:mm:ss') $texte" }

function Invoke-Docker {
    & docker @args
    if ($LASTEXITCODE -ne 0) { throw "docker $($args -join ' ') : code $LASTEXITCODE" }
}

function Copy-Version($de, $vers) {
    foreach ($f in $fichiers) {
        if (Test-Path "$vers\$f") { Remove-Item "$vers\$f" -Recurse -Force }
        if (Test-Path "$de\$f") { Copy-Item "$de\$f" "$vers\$f" -Recurse }
    }
}

# Images privées : accès transmis par un dossier de configuration jetable, pour ne pas remplacer
# la connexion à ghcr.io des autres applications du serveur.
function Get-Images {
    if (-not $env:GHCR_TOKEN) {
        Invoke-Docker pull --quiet $ApiImage
        Invoke-Docker pull --quiet $WebImage
        Invoke-Docker pull --quiet $HttpsImage
        return
    }
    $hote = Invoke-Docker context inspect --format '{{.Endpoints.docker.Host}}'
    $config = Join-Path ([IO.Path]::GetTempPath()) "reporting-rh-$PID"
    New-Item -ItemType Directory $config | Out-Null
    try {
        $acces = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("jeton:$env:GHCR_TOKEN"))
        [IO.File]::WriteAllText("$config\config.json", '{"auths":{"ghcr.io":{"auth":"' + $acces + '"}}}')
        Invoke-Docker --config $config --host $hote pull --quiet $ApiImage
        Invoke-Docker --config $config --host $hote pull --quiet $WebImage
        Invoke-Docker --config $config --host $hote pull --quiet $HttpsImage
    } finally { Remove-Item $config -Recurse -Force }
}

function Get-Migration { Invoke-Docker compose run --rm -T sauvegarde psql -At -c 'SELECT version_num FROM alembic_version' }

function Start-Application {
    Invoke-Docker compose up -d --no-build --remove-orphans --wait --wait-timeout 300
    # Par l'adresse des utilisateurs : 401 = HTTPS, page web et API répondent (aucun compte n'est connecté).
    $code = & curl.exe -sk --noproxy '*' --max-time 20 --retry 5 --retry-connrefused -o NUL -w '%{http_code}' "$url/api/v1/auth/me"
    if ($code -ne '401') { throw "$url ne répond pas comme prévu (HTTP $code)" }
}

if (-not (Test-Path "$Dossier\.env")) { throw "$Dossier\.env absent (docs/RUNBOOK.md §9)" }
$url = (Get-Content "$Dossier\.env" | Where-Object { $_ -match '^APP_URL=' } | Select-Object -Last 1) -replace '^APP_URL=', '' -replace '/?\s*$', ''
if ($url -notlike 'https://*') { throw "APP_URL=https://... attendu dans $Dossier\.env" }

Push-Location $Dossier
try {
    $actuelle = if (Test-Path version.txt) { (Get-Content version.txt -TotalCount 1).Trim() }
    Write-Etape "Version en service : $(if ($actuelle) { $actuelle } else { 'aucune' }) ; demandée : $Version"

    # Tout est téléchargé avant l'arrêt : la coupure se limite à la sauvegarde et au démarrage.
    Get-Images
    Invoke-Docker compose -f "$source\docker-compose.yml" --env-file "$Dossier\.env" pull --quiet db sauvegarde

    if ($actuelle) {
        New-Item -ItemType Directory -Force $precedent | Out-Null
        Copy-Version $Dossier $precedent
    }
    $migration = $null
    try {
        if ($actuelle) { Write-Etape 'Arrêt'; Invoke-Docker compose stop }
        Copy-Version $source $Dossier
        # Lu d'office par toute commande `docker compose` lancée dans ce dossier.
        [IO.File]::WriteAllText("$Dossier\docker-compose.override.yml",
            "services:`n  api:`n    image: $ApiImage`n  web:`n    image: $WebImage`n  https:`n    image: $HttpsImage`n")
        if ($actuelle) {
            $avant = Get-Migration
            $sauvegarde = Invoke-Docker compose run --rm -T sauvegarde sh /scripts/sauvegarde.sh | Select-Object -Last 1
            $migration = $avant
            Write-Etape "Base sauvegardée : $sauvegarde (migration $avant)"
        }
        Write-Etape "Démarrage de $Version"
        Start-Application
        [IO.File]::WriteAllText("$Dossier\version.txt", "$Version`n")
    } catch {
        $erreur = $_
        Write-Etape "ÉCHEC : $erreur"
        & docker compose logs --tail 40 api web https
        if (-not $actuelle) { throw "$Version en échec, aucune version précédente à remettre : $erreur" }

        Write-Etape "Retour à $actuelle"
        Invoke-Docker compose stop
        Copy-Version $precedent $Dossier
        # $migration n'est renseignée qu'une fois la sauvegarde réussie : avant, la base n'a pas changé.
        if ($migration -and (Get-Migration) -ne $migration) {
            Write-Etape "Une migration est passée : base remise depuis $sauvegarde"
            # L'état abandonné est gardé lui aussi.
            Invoke-Docker compose run --rm -T sauvegarde sh /scripts/sauvegarde.sh
            Invoke-Docker compose run --rm -T -e CONFIRMER=oui sauvegarde sh /scripts/restauration.sh $sauvegarde
            # La plus récente redevient ainsi celle de la base en service.
            Invoke-Docker compose run --rm -T sauvegarde sh /scripts/sauvegarde.sh
        }
        Start-Application
        throw "$Version en échec, $actuelle remise en service : $erreur"
    }
    Write-Etape "$Version en service : $url"
} finally { Pop-Location }
