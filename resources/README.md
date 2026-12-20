# Scripts PowerShell usados pelo painel
Cada handler do Electron invoca um script aqui passando parâmetros.

- `cleanup.ps1 -Task <id> -Level <leve|media|profunda>`
- `optimize.ps1 -Tweak <id> -Action <apply|revert>`
- `services.ps1 -ServiceId <id> -State <disabled|manual|automatic>`
- `drivers.ps1 -Kind <gpu|chipset|bios|all> -AcceptOptional <true|false>`

Todos exigem privilégio de Administrador. O app deve ser iniciado como Admin
para que operações como limpeza profunda e tweaks de registro funcionem.
