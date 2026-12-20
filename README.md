# Raul Otimização · Painel Otimizador Windows · v7.4.0

Aplicativo desktop em **Electron + React + Vite + Tailwind** para manutenção, limpeza segura, diagnósticos reais de hardware/BIOS, roteamento/DNS e otimização do Windows, com servidor de autenticação e entitlements assinado com **Ed25519**.

## Funcionalidades

- **Dashboard & Diagnóstico Real**: leitura de CPU, RAM, GPU, armazenamento e status real de tweaks sem placebos.
- **Limpeza Segura**: varredura e remoção por categoria (`sistema`, `navegadores`, `aplicativos`, `gaming`, `lixeira`, `troubleshooting`) com proteção contra junctions/symlinks.
- **Otimização & Rollback**: aplicação e reversão com snapshots de registro e serviços.
- **Serviços, Drivers & Registro**: alteração controlada de serviços (com proteção de serviços críticos), auditoria de drivers e revisão segura de inicialização/registro.
- **Rede & Smart Routing**: diagnóstico de DNS, benchmark comparativo, teste de MTU, Bufferbloat sob carga e Traceroute nativo.
- **Hardware & BIOS / Memória RAM**: leitura avançada de firmware, XMP/DOCP, Resize BAR e limpeza de Standby List.
- **Backups & Integridade**: snapshots com verificação **SHA-256** antes de restaurar e histórico de alterações (`change_log`).

## Como rodar em desenvolvimento

```bash
cd panel-app
npm install
npm run dev
```

## Scripts úteis

- `npm run dev` — inicia backend local (`3001`), Vite (`5173`) e Electron.
- `npm run build` — gera o bundle de produção em `dist/`.
- `npm run check` — valida sintaxe Node/CJS, BOM UTF-8 dos scripts PowerShell e ausência de regressões de bundle.
- `npm test` — executa todas as suítes `node --test` e scripts standalone.
- `npm run package` — gera instalador Windows NSIS x64 em `dist-electron/`.

## Estrutura do projeto

- `src/electron/` — processo principal (`main.cjs`), ponte `preload.cjs` com whitelist estrita e handlers IPC em `src/electron/handlers/`.
- `src/` — interface React, stores Zustand (`src/store/`), componentes e páginas (`src/pages/`).
- `backend/src/` — servidor HTTP de autenticação Discord OAuth2 + PKCE, webhooks HMAC-SHA256 e assinatura Ed25519 de entitlements.
- `resources/scripts/` — scripts PowerShell com BOM UTF-8 e verificação por AST.
- `tests/` — suítes automatizadas de segurança, IPC, backend HTTP, entitlements e PowerShell.

## Aviso de privilégios

Operações que modificam `HKLM`, serviços do Windows, planos de energia, adaptadores de rede ou DISM exigem execução do painel como **Administrador**.
