# Dashboard experimental em Tauri 2

A prévia compartilha os cartões React, gráficos, estilos e indicadores de uso com o Dashboard Electron. O processo Rust disponibiliza cinco comandos de leitura. A versão Electron continua disponível com `npm run dev`. Não há migração de contas, permissões, arquivos do usuário ou operações de manutenção nesta etapa.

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
- A prévia usa a moldura nativa. Os atalhos de manutenção, Game Boost, revisão de FPS e o restante do aplicativo continuam no Electron.

## Hardware, disco, GPU e diagnóstico

- A tela mostra modelo de CPU, processadores lógicos, adaptadores de vídeo, placa-mãe, BIOS e sistema operacional. Use **Atualizar hardware** para repetir o inventário.
- O cartão de disco informa capacidade e espaço livre no volume do sistema. O bloco de hardware mostra a atividade do disco, calculada pelo tempo não ocioso do volume.
- O uso de GPU representa o motor 3D mais ocupado, somando os processos por motor. Não equivale necessariamente ao uso global indicado pelo driver. O Electron pode usar nvidia-smi em máquinas NVIDIA. A prévia Rust utiliza WMI.
- **Analisar PC** coleta quatro amostras separadas por aproximadamente um segundo e mostra as médias. CPU e disco alertam a partir de 90% e a GPU a partir de 95% em pelo menos três amostras. O alerta de RAM usa as regras de memória disponível do Electron. Abaixo de 10% de espaço livre, a tela apresenta um aviso.
- Expanda **RAM disponível** para ver paginação e os três maiores grupos de processos da sessão atual. As leituras não alteram configurações e não são persistidas.
- A ausência de contadores aparece como **Sem leitura**. Em Linux, o diagnóstico local cobre CPU, RAM e espaço do volume raiz. A coleta WMI é exclusiva do Windows.

## Testes e comparação reproduzível

```powershell
npm run check
npm run build
npm run dashboard:build
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features
node dashboard/bench.cjs
cargo run --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features --example sample
```

### Coleta de CPU e memória na primeira etapa

Cada rodada descarta cinco leituras e mede 60, espaçadas por 300 ms para permitir novas amostras de CPU. O intervalo de espera fica fora do tempo medido. Os valores abaixo são milissegundos por consulta em Linux x64.

| Rodada | Coletor | Mediana | P95 |
| --- | --- | ---: | ---: |
| 1 | Electron 31.3.1 | 0,6375 | 7,5284 |
| 1 | Rust em release | 0,0919 | 1,2816 |
| 2 | Electron 31.3.1 | 0,6665 | 9,1775 |
| 2 | Rust em release | 0,0999 | 3,2910 |

O teste executa o handler original `system:info` no modo Node do Electron com perfil e verificação administrativa simulados. Ele coleta mais campos que o novo leitor de CPU e RAM. A diferença observada inclui essa redução de escopo. Não mede tráfego de rede, IPC, renderização, tempo de inicialização ou RAM das janelas.

Para avaliar a migração no Windows, compare as versões de produção no mesmo computador e na mesma carga. Registre separadamente o tempo até a primeira leitura válida, a memória privada de toda a árvore de processos (incluindo WebView2) e o uso de CPU durante cinco minutos em primeiro plano e cinco minutos minimizado. Confirme a recuperação após perda de conectividade. Compare telas equivalentes antes de tirar conclusões sobre o aplicativo completo.

## Comparação da etapa de diagnóstico

Execute os comandos da raiz. O primeiro par processa as mesmas quatro amostras sintéticas. O segundo mede uma execução completa no Windows.

```powershell
node dashboard/diagnostic-bench.cjs
cargo run --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features --example diagnostic
node dashboard/diagnostic-bench.cjs --live
cargo run --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features --example live_diagnostic
```

No teste de cálculo, cada implementação executou cinco lotes de aquecimento e 60 lotes cronometrados de 10.000 análises. A soma de controle foi 193132875 nas duas implementações. A mediana do custo por análise na primeira rodada foi de 1,218 µs no Electron e 0,100 µs em Rust. A economia é pequena em termos absolutos. A espera pelas quatro amostras domina a duração percebida.

Para comparar a execução real, feche outros monitores, mantenha a mesma carga de trabalho, alterne as execuções e confira a cobertura dos contadores. Os tempos impressos excluem a compilação e a inicialização do runtime. Não compare como equivalentes amostras com contadores ausentes ou fontes de GPU diferentes. A execução completa no Windows ainda precisa ser validada.
