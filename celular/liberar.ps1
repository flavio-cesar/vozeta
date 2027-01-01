# Libera no firewall do Windows a porta que o celular usa, só para endereços de rede de casa.
# Precisa de administrador: quem autoriza é a pessoa, na janela do Windows.
param([switch]$Agora)
$programa = (Get-ChildItem (Join-Path $PSScriptRoot '..\programa\*.exe') | Select-Object -First 1).FullName
if (-not $programa) { 'Monte o programa antes.'; Start-Sleep 4; exit 1 }
if (-not $Agora) {
  Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Agora'
  exit
}
Get-NetFirewallApplicationFilter -Program $programa -ErrorAction SilentlyContinue | Get-NetFirewallRule | Remove-NetFirewallRule
try {
  New-NetFirewallRule -DisplayName 'Painel de roteiros, celular' -Direction Inbound -Action Allow -Program $programa -Protocol TCP -LocalPort 4819 -RemoteAddress '192.168.0.0/16', '10.0.0.0/8', '172.16.0.0/12' -Profile Any -ErrorAction Stop | Out-Null
  'Pronto. O celular ja pode ligar.'
} catch { "Nao deu certo: $_" }
Start-Sleep 4
