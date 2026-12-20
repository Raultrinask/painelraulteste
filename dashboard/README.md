# Dashboard experimental em Tauri 2

A prévia compartilha os cartões React, gráficos, estilos e indicadores de uso com o Dashboard Electron. O processo Rust oferece apenas duas consultas de leitura. A versão Electron continua disponível com `npm run dev`. Não há migração de contas, permissões, arquivos do usuário ou operações de manutenção nesta etapa.

## Executar no Windows x64

Instale os [pré-requisitos do Tauri 2](https://v2.tauri.app/start/prerequisites/), incluindo Rust estável com MSVC, ferramentas de compilação C++, Windows SDK e WebView2, além do Node.js com npm. Na raiz do projeto, execute os comandos abaixo. A primeira execução baixa a CLI e as dependências Rust.

```powershell
npm install
npm run dashboard:tauri
```

Para gerar o executável local sem instalador, execute `npm run dashboard:release`. O Vite da prévia usa a porta 5190 e a pasta `dist-dashboard`. Para testar somente a compilação da interface, use `npm run dashboard:build`. Sem o processo Tauri, a página não recebe telemetria.

## Comportamento esperado

- CPU e memória usam um coletor persistente. A primeira amostra de CPU estabelece a referência. A segunda exibe o percentual.
- A latência mede uma conexão TCP a 1.1.1.1 na porta 53 com limite de 1,5 segundo, como na tela inicial Electron. Uma falha não demonstra indisponibilidade geral da internet. O monitor avançado de rotas e tráfego permanece no Electron.
- A tela consulta os dados a cada 3,5 segundos, suspende leituras quando o documento está oculto e não sobrepõe ciclos. Os cartões de CPU e RAM podem atualizar enquanto a consulta de rede aguarda resposta.
- A prévia usa a moldura nativa. O restante da tela inicial, inclusive o disco, continua disponível no aplicativo original.

## Testes e comparação reproduzível

```powershell
npm run check
npm run build
npm run dashboard:build
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features
node dashboard/bench.cjs
cargo run --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features --example sample
```

Cada rodada descarta cinco leituras e mede 60, espaçadas por 300 ms para permitir novas amostras de CPU. O intervalo de espera fica fora do tempo medido. Os valores abaixo são milissegundos por consulta em Linux x64.

| Rodada | Coletor | Mediana | P95 |
| --- | --- | ---: | ---: |
| 1 | Electron 31.3.1 | 0,6375 | 7,5284 |
| 1 | Rust em release | 0,0919 | 1,2816 |
| 2 | Electron 31.3.1 | 0,6665 | 9,1775 |
| 2 | Rust em release | 0,0999 | 3,2910 |

O teste executa o handler original `system:info` no modo Node do Electron com perfil e verificação administrativa simulados. Ele coleta mais campos que o novo leitor de CPU e RAM. A diferença observada inclui essa redução de escopo. Não mede tráfego de rede, IPC, renderização, tempo de inicialização ou RAM das janelas.

Para avaliar a migração no Windows, compare as versões de produção no mesmo computador e na mesma carga. Registre separadamente o tempo até a primeira leitura válida, a memória privada de toda a árvore de processos (incluindo WebView2) e o uso de CPU durante cinco minutos em primeiro plano e cinco minutos minimizado. Confirme a recuperação após perda de conectividade. A prévia cobre apenas os três cartões, portanto resultados do aplicativo completo exigem uma comparação posterior com telas equivalentes.
