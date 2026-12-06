$ErrorActionPreference = 'Stop'
$taskName = 'Buscador Marketplace - Agente local'
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
Write-Host "Tarefa removida: $taskName"

