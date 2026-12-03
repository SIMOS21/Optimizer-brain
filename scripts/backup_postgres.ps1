param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("optimizer_brain_test", "optimizer_brain_e2e")]
    [string] $Database,

    [Parameter(Mandatory = $true)]
    [string] $OutputFile
)

$ErrorActionPreference = "Stop"

if (-not $env:BRAIN_DATABASE_URL) {
    throw "BRAIN_DATABASE_URL requis"
}

$url = [uri] $env:BRAIN_DATABASE_URL
if ($url.AbsolutePath.TrimStart("/") -ne $Database) {
    throw "La sauvegarde doit cibler uniquement une base dédiée"
}

& pg_dump --dbname=$env:BRAIN_DATABASE_URL --format=custom --file=$OutputFile
