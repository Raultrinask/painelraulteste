# Dashboard experimental em Tauri 2

A prévia compartilha os componentes React e os estilos do painel Electron. O Dashboard oferece consultas e monitoramento. A aba Limpeza pode excluir arquivos permanentemente no Windows. A versão Electron continua disponível com `npm run dev`. O processo Rust autentica a sessão pelo portal e verifica as permissões assinadas.

## Instalar e abrir

A prévia é destinada ao Windows 10 ou 11 x64. Execute o arquivo terminado em `-setup.exe`, siga o assistente em português e abra **Raul Dashboard** no menu Iniciar. A instalação é por usuário. O pacote inclui o instalador offline do WebView2, o que aumenta o download e dispensa a instalação manual desse componente.

Quando aparecer **Modo local**, os recursos básicos já estão disponíveis. Na edição conectada, escolha **Entrar pelo site** para usar a conta ou **Continuar como convidado**. O acesso à conta exige internet. Para ajustes que precisam de elevação, feche o painel e use **Executar como administrador** no menu Iniciar se tiver essa permissão.

## Gerar o instalador no Windows x64

Estas etapas são para quem distribui o aplicativo. Prepare o ambiente de desenvolvimento descrito abaixo e instale as dependências do projeto. Execute `npm run dashboard:installer` na raiz. O pacote fica em `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`. Distribua somente o arquivo terminado em `-setup.exe`.

- Sem variáveis do portal, o pacote abre como convidado local, sem ler o cofre de sessões. Recursos de conta ficam indisponíveis.
- Para uma distribuição conectada, defina `RAUL_API_URL` e `RAUL_PORTAL_URL` no ambiente de compilação com as origens HTTPS oficiais. Se o site e a API compartilham a mesma origem, basta definir uma delas. Nunca inclua chaves privadas no aplicativo.
- Antes de publicar, assine o instalador e teste em um Windows limpo com conta padrão. Verifique a primeira abertura sem rede, os atalhos, a atualização e a desinstalação. Na edição conectada, teste também a autorização pelo navegador e o retorno à conta ao reabrir.

## Desenvolvimento no Windows x64

Instale os [pré-requisitos do Tauri 2](https://v2.tauri.app/start/prerequisites/), incluindo Rust estável com MSVC, ferramentas de compilação C++, Windows SDK e WebView2, além do Node.js com npm. Na raiz do projeto, execute os comandos abaixo. A primeira execução baixa a CLI e as dependências Rust.

```powershell
npm install
npm run dashboard:tauri
```

Para gerar o executável local sem instalador, execute `npm run dashboard:release`. O Vite da prévia usa a porta 5190 e a pasta `dist-dashboard`. Para testar somente a compilação da interface, use `npm run dashboard:build`. Sem o processo Tauri, a página não recebe telemetria.

## Comportamento esperado

- CPU e memória usam um coletor persistente. A primeira amostra de CPU estabelece a referência. A segunda exibe o percentual.
- A latência mede uma conexão TCP a 1.1.1.1 na porta 53 com limite de 1,5 segundo, como na tela inicial Electron. Uma falha não demonstra indisponibilidade geral da internet. O monitor avançado usa sondas ICMP independentes desse cartão.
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

## Monitor de conexão no Windows

Em **Rede avançada**, selecione o jogo e a região e clique em **Iniciar monitor**. O destino é uma referência do catálogo compartilhado com o Electron. Pode ser diferente do servidor da partida. A troca de jogo ou região interrompe a sessão. A página oculta suspende novas consultas e o botão **Parar monitor** encerra o agendamento. Uma consulta já iniciada pode terminar.

- O Rust resolve apenas os nomes previstos no catálogo e reutiliza o IPv4 por até 60 segundos. O Windows seleciona a rota com `GetBestRoute`. O monitor consulta o destino e, se houver, o roteador em paralelo com `IcmpSendEcho`. O limite de espera por resposta é de 1,1 segundo.
- `GetIfEntry2` fornece os contadores de entrada e saída da interface usada pela rota. A taxa em Mb/s corresponde a essa interface. O monitor Electron anterior usava o total do computador. Sem duas leituras válidas não há taxa. A troca de interface, roteador ou IP e pausas acima de 12 segundos reiniciam a janela.
- A janela inclui até 30 consultas. O jitter considera respostas consecutivas. Se não houver nenhuma resposta, a perda permanece indeterminada. Os alertas de congestionamento indicam correlação entre tráfego e latência.
- O histórico guarda até dez resumos por jogo a partir da terceira consulta, em `network-monitor` na pasta de dados da prévia Tauri. Não inclui IPs nem nomes dos destinos. Os arquivos do Electron permanecem separados e intactos. Um arquivo ilegível não é sobrescrito.
- O monitor compartilhado usa o backend de cada versão. O Electron continua disponível para comparação. A busca de menor ping e o traceroute do Electron estão fora desta etapa.

### Reproduzir os testes

```powershell
node --test tests/network750.test.cjs tests/network760.test.cjs
cargo test --manifest-path src-tauri/Cargo.toml --locked --no-default-features --release
node dashboard/network-counts.cjs
node dashboard/network-bench.cjs
cargo run --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features --example network
```

Em 100 ciclos com relógio simulado a cada 2,2 segundos, gateway presente e DNS e executáveis simulados, o código Electron solicitou 200 chamadas de ping, 100 de netstat e 22 de route. O caminho Rust não cria esses processos. O teste de contagem não envia pacotes.

Custo em microssegundos para resumir uma janela sintética de 30 leituras em Linux. Foram cinco lotes de aquecimento e 60 lotes de mil cálculos em cada rodada. A soma de controle dos indicadores foi 73544250 nos dois programas em todas as rodadas.

| Rodada | Electron mediana | Rust mediana | Electron P95 | Rust P95 |
| --- | ---: | ---: | ---: | ---: |
| 1 | 5,6351 | 1,0486 | 8,3514 | 1,2473 |
| 2 | 5,1714 | 1,1676 | 7,5746 | 1,4715 |
| 3 | 4,8846 | 1,1782 | 7,4768 | 1,3520 |

O cálculo isolado não mede o tempo para receber respostas, o consumo total de CPU ou RAM, nem o custo das APIs do Windows. Para validar em Windows, rode os testes Rust incluindo o teste local ICMP, compare a mesma região nas duas versões e confira as mudanças entre Wi-Fi, Ethernet e VPN, a suspensão da janela e a persistência do histórico após reiniciar. A validação em Linux incluiu verificação de compilação para Windows x64 e interface com dados simulados.

## Limpeza de arquivos no Windows

Use **Limpeza → Escanear tudo**, revise as categorias, marque os itens e confirme a lista. A tela compartilha o componente React do Electron. A análise cobre 19 tarefas de sistema, navegadores, aplicativos, jogos, Lixeira e diagnóstico. Os perfis não marcam arquivos automaticamente. O cache de shaders exige seleção manual e fica fora do perfil Profunda.

- O processo Rust mantém os caminhos da análise em memória e recebe apenas o identificador da análise e as tarefas selecionadas. Uma nova análise substitui a anterior. Não há execução de PowerShell neste módulo do Tauri.
- O painel verifica identidade, tamanho e data de modificação antes de remover cada arquivo. Ignora links e pontos de nova análise. Arquivos em uso ou sem permissão podem ficar pendentes. Consulte o registro e repita a análise após uma execução parcial.
- A exclusão é permanente. Cancelar interrompe o trabalho restante entre operações. A análise aceita até 250 mil entradas e 180 segundos. A execução verifica o limite de 300 segundos entre operações.
- A Lixeira é global para todas as unidades. O painel compara quantidade e tamanho antes de solicitar o esvaziamento ao Windows com confirmação nativa. Essa comparação não identifica individualmente cada item da Lixeira.
- A tarefa Windows Update tenta parar temporariamente os serviços Windows Update e BITS e reiniciar os que interrompeu. Não há elevação automática. Evite executar durante atualizações e verifique o registro após a conclusão.
- Para validar no Windows, use uma máquina virtual descartável com instantâneo. Teste primeiro sem privilégios administrativos. Confira arquivos bloqueados, junções, cancelamento, confirmação da Lixeira e estado dos serviços antes e depois.

### Medição isolada da limpeza

No Linux x64, cada rodada criou 30 pastas com 40 arquivos de 1 KiB em cada uma. A criação ficou fora da medição. Após um aquecimento, foram medidas nove rodadas de análise, remoção e nova análise. Cada rodada verificou a remoção dos 1.200 arquivos e a pasta vazia.

| Implementação | Mediana | Mínimo | Máximo |
| --- | ---: | ---: | ---: |
| Electron 31.3.1 em modo Node, safeCleanTempDir | 99,80 ms | 88,85 ms | 110,01 ms |
| Rust release, rotina de teste Unix | 7,40 ms | 6,68 ms | 8,12 ms |

O auxiliar de temporários do Electron usa operações assíncronas de arquivo. O teste Rust usa operações síncronas em uma pasta isolada. O resultado não mede o fluxo PowerShell da tela Electron, as APIs do Windows, a interface, o consumo de memória ou o tempo total do aplicativo. A limpeza real no Tauri está disponível apenas no Windows.

Para reproduzir no Linux, execute na raiz do projeto com as dependências instaladas.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features cleanup::tests::benchmark -- --ignored --nocapture
ELECTRON_RUN_AS_NODE=1 ./node_modules/electron/dist/electron dashboard/cleanup-bench.cjs
```

## Memória RAM

A aba reutiliza a tela React do Electron. No Windows, a coleta de RAM, o agrupamento de processos da sessão, a leitura de frequências via WMI, as prioridades de memória e a limpeza manual da memória em espera rodam em Rust. A frequência indica apenas uma estimativa de XMP ou EXPO. A memória privada exibida cobre o processo Rust e exclui o WebView2.

- O painel salva a prioridade original antes do ajuste. Para desfazer, verifica o PID, a criação do processo, o nome, a sessão, o proprietário e a prioridade atual. Aplicativos em primeiro plano ficam fora da redução.
- A inicialização usa o estado de aprovação do Windows para entradas reconhecidas do usuário. Mantém os comandos originais. Estados desconhecidos ficam para revisão no Windows.
- Os backups ficam na pasta de dados local do Tauri e são independentes do Electron. Antes de voltar ao Electron, restaure no Tauri os ajustes que deseja desfazer. A compactação e a inicialização podem persistir após fechar o painel.
- A compactação e a consulta ou remoção da tarefa legada ainda usam comandos fixos do PowerShell. A limpeza manual e as alterações de compactação requerem administrador. A automação de cinco minutos está disponível para sessões VIP validadas com privilégios administrativos.
- A prévia não substitui o aplicativo de produção. Valide em uma VM Windows a leitura dos contadores, os limites sem administrador, a restauração após reabrir o painel e os estados de inicialização após novo login. Não execute os dois gerenciadores simultaneamente.

### Comparação do processamento de memória

Em Linux x64, foram usados 500 processos sintéticos em 50 grupos e dois aplicativos elegíveis. Após quatro lotes de aquecimento, cada versão executou 21 lotes de 200 consultas. As verificações de contagem de candidatos e bytes do maior grupo passaram nas duas versões.

| Fluxo | Mediana por consulta |
| --- | ---: |
| Electron 31.3.1 em modo Node, CSV e montagem do resumo | 187,22 µs |
| Rust release, registros estruturados e montagem do resumo | 43,29 µs |

O teste cobre a preparação do resumo a partir do formato de entrada de cada implementação. O Electron interpreta CSV e verifica se há backup em disco. O Rust recebe registros em memória e uma lista vazia de backups. Não foram medidos a coleta do Windows, o IPC, o WebView2, a economia de RAM ou o desempenho de jogos.

Para repetir no Linux com as dependências instaladas, use a raiz do projeto.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features memory::tests::benchmark -- --ignored --nocapture
ELECTRON_RUN_AS_NODE=1 ./node_modules/electron/dist/electron dashboard/memory-bench.cjs
node --test tests/memory-policy.test.cjs tests/ram-saver.test.cjs tests/startup762.test.cjs tests/game-boost.test.cjs
```

## Sessão, permissões e limpeza automática

A prévia usa a mesma tela React do Electron. No Windows, **Entrar pelo site** abre o navegador padrão. O Rust solicita um código ao portal e consulta a autorização com PKCE S256 durante até cinco minutos. **Sincronizar agora** antecipa a consulta. O login dispensa um servidor de retorno no computador.

No desenvolvimento, o portal deve estar em execução separadamente. Por padrão, as duas origens usam `http://127.0.0.1:3001`. Para outro ambiente, defina `RAUL_API_URL` e `RAUL_PORTAL_URL` antes de compilar o Tauri. Use origens HTTPS sem caminho fora do ambiente local. A prévia não inicia o servidor Node automaticamente.

O token é guardado pelo DPAPI do usuário do Windows, separado dos dados do Electron. O React recebe somente os dados de apresentação e as permissões. A restauração requer validação pelo servidor. Ao perder a conexão durante uma sessão, a prévia suspende as permissões restritas. **Sair** limpa a sessão local e tenta encerrar a sessão remota.

O módulo Rust verifica a assinatura Ed25519 com a chave pública do projeto, o identificador da conta e o prazo de 30 dias com tolerância de 60 segundos para o relógio adiantado. O portal precisa assinar com a chave correspondente. Sem assinatura válida, ficam disponíveis os recursos básicos. A participação na comunidade depende da confirmação assinada do portal. O Tauri não importa desbloqueios locais do Electron.

- **Convidado** permite usar funções básicas sem sincronização.
- **Comunidade ou VIP** permite reduzir a prioridade de memória. O usuário pode desfazer ajustes anteriores.
- **VIP** permite pausar entradas de inicialização, analisar relatórios de erros e Delivery Optimization e limpar caches de GPU, Steam e Epic. A separação dessas tarefas é a política adotada nesta prévia.
- **VIP e administrador** permite ativar a limpeza automática em Memória RAM. A cada cinco minutos, com o painel aberto, o Rust revalida a sessão antes de executar. Sair, perder a permissão ou ficar sem validação interrompe a automação. A limpeza manual continua separada.

### Medição local de permissões

Em Linux x64, com chave temporária e dados sintéticos, foram feitos quatro lotes de aquecimento e 21 lotes medidos de 200 verificações por versão. O tempo mediano por validação foi de 43,70 µs em Rust release e 54,37 µs no Electron 31.3.1 em modo Node. A medição inclui a validação local da assinatura e do prazo, sem rede, navegador, DPAPI ou limpeza de RAM. O teste do Electron também compara a classificação do catálogo em Rust com a do projeto original.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features auth::policy::tests::benchmark -- --ignored --nocapture
ELECTRON_RUN_AS_NODE=1 ./node_modules/electron/dist/electron dashboard/auth-bench.cjs
```

Antes da distribuição, valide em Windows com o portal de homologação o login, o cancelamento, a restauração após reabrir, a revogação durante o intervalo e a execução com e sem administrador. Para voltar ao Electron, encerre a sessão no Tauri e abra o painel anterior.

## Otimizações do Windows no Tauri

Abra **Otimizações** para consultar os 33 ajustes do hub React e o cartão de energia. O backend Rust lê e altera 45 valores do Registro em 27 ajustes. A preferência de GPU por aplicativo e os planos de energia usam APIs do Windows. Os seis ajustes especializados usam Rust sem iniciar processos externos. Nagle usa o Registro por interface, USB usa os índices AC e DC do plano, HPET usa o provedor WMI do BCD e as cinco tarefas permitidas usam o Agendador via COM. A moderação de interrupções e a Ethernet econômica usam as propriedades do driver no Registro e reiniciam a placa via WMI. A conexão pode cair temporariamente. O Benchmark FPS continua no Electron.

Antes de alternar entre versões, reverta os ajustes que deseja desfazer no aplicativo de origem. O Tauri mantém cópias próprias em `optimization` no diretório local de dados do aplicativo. Restaurar padrões sem cópia pode substituir personalizações. A remoção da configuração de HPET é manual e não oferece reversão automática. O lote exige VIP e só inclui os seis ajustes permitidos por `batchTweaks.json`.

### Verificação

Em uma VM Windows com ponto de restauração, compare os valores antes e depois de aplicar e reverter um ajuste. Reinicie o aplicativo entre as operações para verificar a persistência da cópia. Confira também a preferência de GPU de um executável de teste e restaure o plano de energia original. Verifique as mensagens sem privilégios administrativos antes de testar operações elevadas.

Para comparar a validação de 27 cópias válidas em memória, execute na raiz do projeto em Bash com as dependências instaladas.

```bash
cargo test --manifest-path src-tauri/Cargo.toml --release --no-default-features --locked optimization::tests::benchmark -- --ignored --nocapture
ELECTRON_RUN_AS_NODE=1 ./node_modules/electron/dist/electron dashboard/optimization-bench.cjs
```

Cada resultado representa a mediana por conjunto em 21 séries de 1.000 repetições após aquecimento. O Rust valida os valores na ordem do catálogo e o Electron procura as entradas. A medição exclui disco, Registro, IPC, renderização e PowerShell.

### Ajustes especializados

O Tauri lê as cópias anteriores dos cinco ajustes reversíveis. A restauração procura o GUID original da placa ou do plano, mesmo após uma troca de plano. Se o destino estiver ausente, preserve a cópia e reconecte o dispositivo antes de tentar de novo. A opção HPET remove apenas a configuração explícita de `useplatformclock` da entrada de inicialização atual.

Em uma VM Windows, execute o teste de leitura como administrador. Confira quais ajustes foram identificados como indisponíveis e compare com o hardware presente.

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --locked windows_special_read_only -- --ignored --nocapture
```

Antes de testar gravações, crie um instantâneo da VM e use um console local. Teste os ajustes de rede em uma placa compatível. Verifique se os valores originais retornam após reverter, incluindo os valores ausentes do TCP, as tarefas já desabilitadas e os dois índices USB após mudar de plano. Restaure o instantâneo da VM depois do teste de HPET.

Para medir leitura e validação de cinco arquivos temporários por conjunto, execute em Bash.

```bash
cargo test --manifest-path src-tauri/Cargo.toml --release --no-default-features --locked benchmark_special -- --ignored --nocapture
ELECTRON_RUN_AS_NODE=1 ./node_modules/electron/dist/electron dashboard/special-bench.cjs
```

Os dois testes usam os mesmos dados e medem a mediana de 21 séries de 500 conjuntos após quatro séries de aquecimento. O HPET não gera cópia. O teste inclui metadados, leitura em cache, interpretação do JSON e validação. Ele não mede chamadas aos provedores do Windows nem a duração de uma otimização.

## Serviços do Windows

Abra **Serviços** para consultar os 18 itens do catálogo compartilhado com o Electron. Use **Escanear serviços** para atualizar a leitura. O painel distingue serviços ausentes de consultas sem permissão. Para alterar a inicialização, execute o painel como administrador. A aplicação das recomendações em lote também exige VIP no Tauri.

A versão Rust usa o Gerenciador de Controle de Serviços do Windows. Antes de alterar um serviço, registra seu modo e estado em um arquivo JSON na subpasta `services` dos dados locais do aplicativo. O mesmo arquivo registra a confirmação da alteração. Para desfazer o modo de inicialização, selecione o valor anterior na tela. Essas cópias ficam separadas do histórico do Electron.

O modo manual mantém o estado de execução. O modo automático solicita iniciar um serviço parado e o modo desativado solicita parar um serviço ativo sem forçar a parada de dependências. A confirmação do modo de inicialização e o resultado da solicitação de execução aparecem no log. Após uma transição, atualize a consulta para conferir o estado final.

### Comparação local

Em Bash, após instalar as dependências, execute na raiz do projeto.

```bash
cargo test --manifest-path src-tauri/Cargo.toml --release --no-default-features --locked bench_services -- --ignored --nocapture
ELECTRON_RUN_AS_NODE=1 ./node_modules/electron/dist/electron dashboard/services-bench.cjs
```

Os testes montam as linhas dos 18 serviços em modo manual e parados, com e sem conversão para JSON. O Electron indexa a lista simulada por nome. O Rust recebe o estado na consulta de cada item do catálogo. A mediana usa 21 séries de 1.000 listas após quatro séries de aquecimento. A comparação exclui consultas ao Windows, execução de PowerShell, IPC e renderização.

Em uma VM Windows de teste, confira a lista sem elevação. Com um instantâneo da VM e privilégios administrativos, altere um serviço dispensável, compare seu modo com o console de Serviços do Windows e restaure o modo original. Verifique também a cópia local antes de testar o lote em uma VM descartável.

## Discos e SSD

A tela usa as APIs Win32 para listar volumes fixos acessíveis, ler o nome e medir capacidade e espaço livre. A unidade inicial é a do Windows quando disponível. Atualizar preserva a seleção. Se a unidade desaparecer, selecione outra antes de executar uma ação.

As consultas básicas funcionam como convidado. Abra como administrador para realizar manutenção e consultar a reserva do Windows. A edição Tauri segue a permissão VIP de manutenção avançada para a ação global SATA / NTFS / TRIM.

- **Otimizar** usa a opção `/O` do Windows na unidade selecionada. **CHKDSK** executa a verificação online `/scan` do NTFS.
- **Armazenamento reservado** consulta e altera a reserva via DISM. A confirmação exige nova leitura. Aguarde atualizações pendentes antes de repetir uma operação recusada.
- **SATA / NTFS / TRIM** modifica o comportamento de último acesso do NTFS no sistema e solicita TRIM em todos os volumes fixos identificados como SSD compatível via WMI. A identificação cruza os identificadores físicos e as partições. Identificadores ausentes ou ambíguos são descartados. O indicador de estado reflete o ajuste NTFS. O resultado do TRIM aparece na mensagem da operação.
- Antes da alteração global, o painel exporta as chaves disponíveis para a subpasta `disk` dos dados locais do aplicativo. A cópia de FileSystem é obrigatória. Uma falha de TRIM pode ocorrer depois de o ajuste NTFS ser aplicado.

O backend Rust usa os utilitários do Windows em System32 (defrag, chkdsk, dism, reg e fsutil) sem executar PowerShell. Não é necessário instalar ferramentas extras. A tela não fornece diagnóstico SMART.

### Validação e desempenho

No Windows, execute o teste de leitura com `cargo test --manifest-path src-tauri/Cargo.toml --locked windows_disk_read_only -- --ignored --nocapture`. Compare os volumes com o Gerenciamento de Disco. Teste alterações em máquina de teste com cópia de segurança, verificando a seleção, os relatórios de erro e a reserva antes e depois da operação.

Para reproduzir a comparação em Bash, execute na raiz do projeto.

```bash
cargo test --manifest-path src-tauri/Cargo.toml --release --no-default-features --locked bench_disks -- --ignored --nocapture
ELECTRON_RUN_AS_NODE=1 ./node_modules/electron/dist/electron dashboard/disk-bench.cjs
```

O teste mede a montagem e a serialização de quatro volumes simulados. O Electron recebe o JSON que seria produzido pelo PowerShell. O Rust recebe dados em bytes e calcula os valores exibidos. A mediana considera 21 séries de 1.000 listas após quatro séries de aquecimento. A medição exclui acesso ao Windows, tempo dos utilitários, IPC e renderização.
