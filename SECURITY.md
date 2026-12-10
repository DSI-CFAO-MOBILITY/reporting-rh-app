# Politique de sécurité

Reporting RH traite des données de paie nominatives. Toute faille, même supposée, doit être signalée.

## Signaler une vulnérabilité
- **Ne pas** ouvrir de ticket ni de PR décrivant la faille.
- Écrire aux responsables du dépôt (voir [.github/CODEOWNERS](.github/CODEOWNERS)) ou à la DSI CFAO Mobility, avec :
  la version ou le commit, les étapes pour reproduire, l'impact constaté et, si possible, une correction.
- Un accusé de réception est envoyé sous **2 jours ouvrés**.

## Délais de correction (à partir de la confirmation)
| Gravité (CVSS 4.0) | Correction en production |
|---|---|
| Critique (9,0 à 10) | 7 jours |
| Haute (7,0 à 8,9) | 30 jours |
| Moyenne (4,0 à 6,9) | 90 jours |
| Faible (moins de 4) | prochaine version |

Une faille exploitée, ou une fuite de données personnelles, est traitée comme une violation de données :
la DSI notifie l'autorité de protection des données et les personnes concernées dans les délais légaux
(loi camerounaise n° 2024/017).

## Versions suivies
Seule la dernière version publiée (tag `vX.Y.Z`, voir les releases) reçoit les correctifs.

## Ce que fait la chaîne d'intégration
SAST (Semgrep, Bandit), secrets (gitleaks), failles des dépendances (pip-audit, npm audit, Dependabot),
failles des images (Trivy), SBOM CycloneDX, contrôle des licences, ZAP baseline chaque semaine,
images signées (cosign) à chaque version. Détail : [docs/RUNBOOK.md](docs/RUNBOOK.md).
