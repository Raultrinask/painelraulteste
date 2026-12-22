param([string]$UpgradeId = "")
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function ConvertTo-SafeText {
  param([AllowNull()][object]$Value)
  if ($null -eq $Value) { return '' }
  $text = [string]$Value
  $text = $text -replace '\x1B\[[0-?]*[ -/]*[@-~]', ''
  return ($text -replace '[\x00-\x1F\x7F]', '').Trim()
}

# Cache único O(N) de publishers para evitar varrer o Registro para cada pacote winget
$script:PublisherLookup = @{}
foreach ($root in @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*')) {
  foreach ($item in @(Get-ItemProperty -Path $root -ErrorAction SilentlyContinue)) {
    if ($item.DisplayName -and $item.Publisher) {
      $key = ([string]$item.DisplayName).Trim().ToLowerInvariant()
      if (-not $script:PublisherLookup.ContainsKey($key)) {
        $script:PublisherLookup[$key] = ConvertTo-SafeText $item.Publisher
      }
    }
  }
}

function Parse-WingetTable {
  param([string[]]$Lines)
  # Localiza a linha separadora '---------' independentemente do idioma do Windows (EN/PT-BR/ES)
  $sepIndex = -1
  for ($i = 1; $i -lt $Lines.Count; $i++) {
    $candidateSep = ConvertTo-SafeText $Lines[$i]
    if ($candidateSep -match '^-{15,}$') {
      $sepIndex = $i
      break
    }
  }
  if ($sepIndex -lt 1) { return @() }

  $header = ConvertTo-SafeText $Lines[$sepIndex - 1]
  $colMatches = [regex]::Matches($header, '\S+')
  if ($colMatches.Count -lt 4) { return @() }

  $col0Start = $colMatches[0].Index
  $idStart = $colMatches[1].Index
  $versionStart = $colMatches[2].Index
  $availableStart = if ($colMatches.Count -ge 4) { $colMatches[3].Index } else { $header.Length }
  $sourceStart = if ($colMatches.Count -ge 5) { $colMatches[4].Index } else { $header.Length + 16 }

  $items = New-Object System.Collections.Generic.List[object]

  for ($i = $sepIndex + 1; $i -lt $Lines.Count; $i++) {
    $line = ConvertTo-SafeText $Lines[$i]
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    if ($line -match '^\d+\s+\S+.*(available|dispon|atualiz)') { continue }
    if ($line.Length -lt ($versionStart + 1)) { continue }

    $name = $line.Substring($col0Start, [Math]::Min($idStart - $col0Start, $line.Length - $col0Start)).Trim()
    if ($line.Length -le $idStart) { continue }
    $idLen = [Math]::Max(0, [Math]::Min($versionStart - $idStart, $line.Length - $idStart))
    $id = $line.Substring($idStart, $idLen).Trim()

    $curLen = [Math]::Max(0, [Math]::Min($availableStart - $versionStart, $line.Length - $versionStart))
    $current = if ($line.Length -gt $versionStart) { $line.Substring($versionStart, $curLen).Trim() } else { '' }

    $available = ''
    $source = 'winget'
    if ($colMatches.Count -ge 5 -and $line.Length -gt $availableStart) {
      $avLen = [Math]::Max(0, [Math]::Min($sourceStart - $availableStart, $line.Length - $availableStart))
      $available = $line.Substring($availableStart, $avLen).Trim()
      if ($line.Length -gt $sourceStart) {
        $source = $line.Substring($sourceStart).Trim()
      }
    } elseif ($line.Length -gt $availableStart) {
      $source = $line.Substring($availableStart).Trim()
    }

    if (-not $name -or -not $id) { continue }
    if ($id -eq $colMatches[1].Value -and $name -eq $colMatches[0].Value) { continue }

    $hasUpdate = $available -and $available -notin @('Unknown','N/A','Desconhecida','Desconhecido') -and ($source -eq 'winget' -or $colMatches.Count -ge 5)
    # Se só existem 4 colunas (Name, Id, Version, Source), não há coluna Available
    if ($colMatches.Count -eq 4) { $hasUpdate = $false; $available = '' }

    $pubKey = $name.ToLowerInvariant()
    $publisher = if ($script:PublisherLookup.ContainsKey($pubKey)) { $script:PublisherLookup[$pubKey] } else { '' }
    $safeSource = if ($source) { $source } else { 'winget' }

    $items.Add([PSCustomObject]@{
      id = $id
      name = $name
      currentVersion = $current
      newVersion = if ($hasUpdate) { $available } else { $null }
      publisher = $publisher
      source = $safeSource
      status = if ($hasUpdate) { 'available' } else { 'installed' }
      supported = ($safeSource -eq 'winget')
      updateAvailable = [bool]$hasUpdate
    })
  }
  return $items.ToArray()
}

# Use somente o pacote oficial instalado pelo Windows, sem consultar o PATH.
$env:PSModulePath = Join-Path $PSHOME 'Modules'
$pkg = Get-AppxPackage -Name Microsoft.DesktopAppInstaller -ErrorAction SilentlyContinue |
  Where-Object { $_.PackageFamilyName -eq 'Microsoft.DesktopAppInstaller_8wekyb3d8bbwe' -and $_.Status -eq 'Ok' } |
  Select-Object -First 1
$winget = $null
if ($pkg -and $pkg.InstallLocation) {
  $candidate = Join-Path $pkg.InstallLocation 'winget.exe'
  $signature = Get-AuthenticodeSignature -LiteralPath $candidate -ErrorAction SilentlyContinue
  if ($signature.Status -eq 'Valid' -and $signature.SignerCertificate.Subject -match '(^|, )O=Microsoft Corporation(,|$)') {
    $winget = $candidate
  }
}
if ($UpgradeId) {
  if (!$winget -or $UpgradeId -notmatch '^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$') { throw 'Winget ou pacote inválido.' }
  & $winget upgrade --id $UpgradeId --exact --source winget --silent --accept-source-agreements --accept-package-agreements
  exit $LASTEXITCODE
}
if (-not $winget) {
  [PSCustomObject]@{ ok=$false; wingetAvailable=$false; error='Windows Package Manager (winget) não está disponível.'; items=@(); scannedAt=(Get-Date).ToString('o') } | ConvertTo-Json -Compress -Depth 8
  exit 0
}

try {
  $env:NO_COLOR = '1'
  $output = @(& $winget list --accept-source-agreements --disable-interactivity 2>&1 | ForEach-Object { [string]$_ })
  $items = Parse-WingetTable -Lines $output
  [PSCustomObject]@{
    ok = $true
    wingetAvailable = $true
    items = @($items)
    installedCount = @($items).Count
    updateCount = @($items | Where-Object updateAvailable).Count
    scannedAt = (Get-Date).ToString('o')
  } | ConvertTo-Json -Compress -Depth 8
} catch {
  [PSCustomObject]@{ ok=$false; wingetAvailable=$true; error=(ConvertTo-SafeText $_.Exception.Message); items=@(); scannedAt=(Get-Date).ToString('o') } | ConvertTo-Json -Compress -Depth 8
}
