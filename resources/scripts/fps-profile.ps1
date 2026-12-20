param(
  [Parameter(Mandatory=$true)][string]$Executables,
  [Parameter(Mandatory=$true)][string]$Folder,
  [ValidateSet("read","pause","restore")][string]$Mode="read",
  [ValidateSet("screen","cpu","io","page","gpu")][string]$Field="screen"
)
$ErrorActionPreference="Stop"
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$defs=@{
  screen=@{root="HKCU:\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers"; values=@("~ DISABLEDXMAXIMIZEDWINDOWEDMODE")}
  gpu=@{root="HKCU:\Software\Microsoft\DirectX\UserGpuPreferences";values=@("GpuPreference=2;")}
  cpu=@{name="CpuPriorityClass";values=@(3,6)}
  io=@{name="IoPriority";values=@(3)}
  page=@{name="PagePriority";values=@(5)}
}

function Get-MatchingValues($exe,$fieldId) {
  $definition=$defs[$fieldId]
  $root=$definition.root
  if (!$root) { $root="HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options\$exe\PerfOptions" }
  if (!(Test-Path -LiteralPath $root)) {return}
  $k=Get-Item -LiteralPath $root
  foreach($name in $k.GetValueNames()) {
    if ($definition.name) {
      if ($name -ne $definition.name -or $k.GetValueKind($name) -ne "DWord") { continue }
    } else {
      if ($name -ne $exe -and ($name -notmatch '^[a-zA-Z]:[\\/]' -or [IO.Path]::GetFileName($name) -ne $exe)) {continue}
      if ($k.GetValueKind($name) -ne "String") {continue}
    }
    $v=$k.GetValue($name)
    if ($definition.values -contains $v) { [pscustomobject]@{name=$name;value=$v} }
  }
}

function Change-Value($exe,$fieldId,$backup,$found) {
  $definition=$defs[$fieldId]
  $root=$definition.root
  if (!$root) { $root="HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options\$exe\PerfOptions" }
  if ($Mode -eq "pause") {
    if ($found.Count -ne 1 -or (Test-Path -LiteralPath $backup)) {throw "Releia o estado antes de testar."}
    $record=$found[0]
  } else {
    $record=Get-Content -LiteralPath $backup -Raw -Encoding UTF8 | ConvertFrom-Json
  }
  $name=[string]$record.name
  if ($definition.values -notcontains $record.value) {throw "Valor incompatível."}
  if ($definition.name) {
    if ($name -ne $definition.name) {throw "Propriedade incompatível."}
  } elseif ($name -ne $exe -and ($name -notmatch '^[a-zA-Z]:[\\/]' -or [IO.Path]::GetFileName($name) -ne $exe)) { throw "Caminho de jogo inválido." }
  $subkey=$root.Substring(6)
  $hive=if ($definition.name) { [Microsoft.Win32.Registry]::LocalMachine } else { [Microsoft.Win32.Registry]::CurrentUser }
  $key=$hive.OpenSubKey($subkey,$true)
  if (!$key) {throw "Não foi possível abrir a chave original."}
  try {
    $current=$key.GetValue($name,$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    $kind=if($definition.name) {[Microsoft.Win32.RegistryValueKind]::DWord} else {[Microsoft.Win32.RegistryValueKind]::String}
    if ($Mode -eq "pause") {
      if ($current -ne $record.value -or $key.GetValueKind($name) -ne $kind) {throw "O valor mudou."}
      $temp="$backup.$PID.tmp"
      $record | ConvertTo-Json -Compress | Out-File -LiteralPath $temp -Encoding utf8
      $test=Get-Content -LiteralPath $temp -Raw -Encoding utf8 | ConvertFrom-Json
      if ($test.name -ne $name -or $test.value -ne $current) {throw "Falha no backup."}
      [IO.File]::Move($temp,$backup)
      $key.DeleteValue($name,$true)
      if ($key.GetValueNames() -contains $name) {throw "Pausa não confirmada."}
    } else {
      if ($null -ne $current -and ($current -ne $record.value -or $key.GetValueKind($name) -ne $kind)) {throw "Outro ajuste foi feito. Backup mantido."}
      if ($null -eq $current) { $key.SetValue($name,$record.value,$kind) }
      if ($key.GetValue($name) -ne $record.value -or $key.GetValueKind($name) -ne $kind) {throw "Restauração não confirmada."}
      Remove-Item -LiteralPath $backup -Force
    }
  } finally { $key.Dispose() }
}

try {
  $list=@($Executables.Split(','))
  if ($Mode -ne "read" -and $list.Count -ne 1) {throw "Escolha um jogo."}
  $rows=@(foreach($exe in $list) {
    if ($exe -notmatch '^[a-zA-Z0-9_ .-]+\.exe$' -or $exe -eq "javaw.exe") {throw "Executável incompatível."}
    if ($Mode -ne "read" -and (Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($exe)) -ErrorAction SilentlyContinue)) {
      throw "Feche o jogo antes de testar ou repor o valor."
    }
    foreach ($item in @("screen","cpu","io","page","gpu")) {
      if($Mode -ne "read" -and $item -ne $Field) {continue}
      $backup=Join-Path $Folder "fps-$exe-$item.json"
      $found=@(Get-MatchingValues $exe $item)
      if ($Mode -ne "read") {Change-Value $exe $item $backup $found;continue}
      $saved=Test-Path -LiteralPath $backup
      if ($found.Count -or $saved) {
        [pscustomobject]@{exe=$exe;field=$item;paused=$saved;ambiguous=($found.Count -gt 1);bare=[bool]($found.Count -and $found[0].name -eq $exe);value=if ($found.Count) {$found[0].value}}
      }
    }
  })
  [PSCustomObject]@{ok=$true;rows=$rows} | ConvertTo-Json -Compress -Depth 4
} catch {
  $msg=if ($_.Exception.Message -match '^(Feche o jogo|Outro ajuste|Releia o estado|O valor mudou)') { $_.Exception.Message } else {"Não foi possível confirmar o ajuste. Verifique permissões e atualize a lista."}
  [PSCustomObject]@{ok=$false;error=$msg} | ConvertTo-Json -Compress
}
