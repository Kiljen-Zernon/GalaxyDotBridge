param([Parameter(Mandatory=$true)][string]$ModKit,[string]$Python='python')
$ErrorActionPreference='Stop'
$exe=(Resolve-Path -LiteralPath $ModKit).Path
$node=(Get-Command node -ErrorAction Stop).Source
Get-Command $Python -ErrorAction Stop | Out-Null
$env:GALAXY_MCP_EXE=$exe
$env:GALAXY_PYTHON=$Python
$env:GALAXY_NODE=$node
Set-Location -LiteralPath $PSScriptRoot
$created=$false
$mutex=[Threading.Mutex]::new($true,'Local\GalaxyDotBridgePublicLauncher',[ref]$created)
if(-not $created){$mutex.Dispose();throw 'Another public bridge launcher is running'}
try { & $node (Join-Path $PSScriptRoot 'bridge.js') serve } finally {$mutex.ReleaseMutex();$mutex.Dispose()}
