param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("optimizer_brain_test", "optimizer_brain_e2e")]
    [string] $Database,

    [Parameter(Mandatory = $true)]
    [string] $InputFile
)

$ErrorActionPreference = "Stop"

if (-not $env:BRAIN_DATABASE_URL) {
    throw "BRAIN_DATABASE_URL requis"
}
if (-not (Test-Path -LiteralPath $InputFile -PathType Leaf)) {
    throw "Fichier de sauvegarde introuvable"
}

$url = [uri] $env:BRAIN_DATABASE_URL
if ($url.AbsolutePath.TrimStart("/") -ne $Database) {
    throw "La restauration doit cibler uniquement une base dédiée"
}

Write-Host "Restauration explicite dans $Database"
& pg_restore --dbname=$env:BRAIN_DATABASE_URL --clean --if-exists --no-owner $InputFile
