# Raul Otimização · Painel Otimizador Windows

Aplicativo desktop em **Electron + React + Vite + Tailwind** para manutenção, limpeza segura, diagnósticos reais de hardware/BIOS, roteamento/DNS e otimização do Windows, com servidor de autenticação e entitlements assinado com **Ed25519**.

## Instalação da prévia para Windows x64

Quando houver uma versão publicada, baixe o arquivo `-setup.exe` do **Raul Dashboard** na seção **Releases** do repositório. Abra o instalador, clique em **Instalar** e, ao concluir, abra **Raul Dashboard** pelo menu Iniciar. O instalador inclui o WebView2. O usuário não precisa instalar Node.js, Rust ou ferramentas de desenvolvimento.

A edição local abre diretamente como convidado. Na edição conectada, entre pelo site ou escolha **Continuar como convidado**. Algumas alterações no sistema exigem permissão de administrador. A prévia ainda não inclui todas as telas do Electron.

Consulte o [guia de distribuição](dashboard/README.md) para gerar o instalador.

## Funcionalidades

- **Dashboard & Diagnóstico Real**: leitura de CPU, RAM, GPU, armazenamento e status real de tweaks sem placebos.
- **Limpeza Segura**: varredura e remoção por categoria (`sistema`, `navegadores`, `aplicativos`, `gaming`, `lixeira`, `troubleshooting`) com proteção contra junctions/symlinks.
- **Otimização & Rollback**: aplicação e reversão com snapshots de registro e serviços.
- **Serviços, Drivers & Registro**: alteração controlada de serviços (com proteção de serviços críticos), auditoria de drivers e revisão segura de inicialização/registro.
- **Rede & Smart Routing**: diagnóstico de DNS, benchmark comparativo, teste de MTU, Bufferbloat sob carga e Traceroute nativo.
- **Hardware & BIOS / Memória RAM**: leitura avançada de firmware, XMP/DOCP, Resize BAR e limpeza de Standby List.
- **Backups & Integridade**: snapshots com verificação **SHA-256** antes de restaurar e histórico de alterações (`change_log`).

## Desenvolvimento no Windows

Instale o Node.js com npm. Abra um terminal na raiz do repositório, onde se encontra o `package.json` do aplicativo. Consulte o campo `version` desse arquivo para identificar a versão do painel.

```powershell
npm install
npm run dev
```

O Electron aguarda uma resposta HTTP da interface em `http://localhost:5173`. Se a porta estiver ocupada, o Vite encerra a inicialização. Verifique qual aplicativo está usando a porta antes de tentar novamente.

Para acompanhar os registros separadamente, execute cada comando em um terminal próprio, na raiz do projeto.

1. Inicie o servidor com `npm run dev:backend`.
2. Execute `npm run dev:vite` e confirme o endereço exibido pelo Vite.
3. Abra o painel com `npm run dev:electron`. Esse comando ativa o modo de desenvolvimento sem exigir uma compilação prévia.

## Scripts úteis

- `npm run dev` — inicia o backend, o Vite e o Electron juntos. Ao fechar o aplicativo, os demais processos também são encerrados.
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
