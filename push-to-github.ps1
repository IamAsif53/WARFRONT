# push-to-github.ps1
#
# PURPOSE: First-time push of this project to https://github.com/IamAsif53/WARFRONT.git
#
# IMPORTANT NOTES:
# - A HUMAN should run this script. It is not meant to be run automatically.
# - This script is safe to re-run ONLY on a fresh clone of the repository.
#   On an existing repository it will FAIL, because `git init` on a repo that
#   already has commits is not the intended flow and `git remote add origin`
#   errors out when the remote named "origin" already exists.
# - Do not run this while other workers are still editing files in this tree;
#   it would capture a half-finished state.

Set-Location "f:\A GAME\Cinder"

git init -b main
git add .
git commit -m "WARFRONT initial import"
git remote add origin https://github.com/IamAsif53/WARFRONT.git
git push -u origin main

if ($LASTEXITCODE -eq 0) {
    Write-Host "SUCCESS: Pushed to https://github.com/IamAsif53/WARFRONT.git (branch main)." -ForegroundColor Green
} else {
    Write-Host "FAILURE: git push exited with code $LASTEXITCODE. Nothing was pushed to the remote." -ForegroundColor Red
}
