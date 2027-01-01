# Desempenho em coleções grandes

## O que mudou

O início abria o banco e aguardava o RWKV-Instant percorrer todas as respostas, mesmo para quem só queria consultar a biblioteca. A janela de cartões pedia a coleção completa, inclusive todo o histórico com o contexto de cada resposta. A abertura e a chegada do foco também podiam disparar duas leituras concorrentes.

Agora o início recebe as obras, a atividade e os cartões novos antes de calcular a fila. Enquanto o total está pendente, o botão permite abrir os baralhos e o indicador de pendências mostra **Calculando…**. A interface só informa que a revisão está em dia quando o cálculo termina. Uma resposta tardia não substitui uma coleção mais recente.

O navegador recebe os cartões, os exemplos e oito dias de notas resumidas. A janela cobre os filtros de sete dias e a cota diária, incluindo a margem para mudanças de horário. O histórico do cartão, a manutenção e as estatísticas consultam as notas completas da seleção quando abertos. A tela de revisão continua usando o histórico completo. As janelas compartilham a leitura em andamento ao receber foco, mas uma alteração durante a leitura invalida o resultado e solicita dados novos.

O núcleo evita copiar os objetos de cartões e exemplos ao formar a resposta. As leituras do dicionário compartilham uma transação de leitura. Bases sem níveis ou metadados dispensam as respectivas consultas repetidas. A posição na fila dos novos só é calculada para exibir ou ordenar essa coluna.

## Estado local do RWKV-Instant

O arquivo descartável `instant-cache-v1.bin` fica junto a `study.sqlite`. Ele guarda o estado do modelo após a reprodução de uma sequência de respostas. A probabilidade de lembrar o cartão é calculada novamente com a data e o horário atuais. A agenda, o histórico e os dados sincronizados permanecem no banco.

O aplicativo valida a integridade do arquivo, os pesos e a versão do modelo, o fuso e a sequência de entradas já processadas. Essa sequência inclui cartão, baralho, instante, nota e duração. Respostas posteriores são processadas normalmente. Uma alteração no trecho salvo, por exemplo após desfazer uma resposta ou sincronizar uma revisão antiga, exige reconstruir o estado. Se o arquivo faltar ou estiver corrompido, o aplicativo refaz o cálculo. Se o modelo estiver ausente, a agenda do FSRS continua disponível.

O Nagi tenta gravar o arquivo depois de processar pelo menos 2.048 respostas adicionais desde o último ponto salvo. Ele grava em blocos, confere a integridade antes de restaurar o estado e substitui o arquivo de forma atômica. A versão 0.34.1 limita o arquivo a 512 MiB de dados do modelo. A substituição pode precisar de espaço para o arquivo anterior e o temporário ao mesmo tempo. Se o estado exceder o limite ou o disco estiver cheio, o cálculo ainda funciona e pode ser repetido ao reabrir. O índice por data e identificador da resposta evita ordenar o histórico inteiro a cada reconstrução.

## Medições em produção no Windows

A comparação usou o Nagi 0.34.0, commit `1cf707e`, e a versão 0.34.1. Ambos foram compilados com Vite em produção e Cargo `--release --locked --features tauri/custom-protocol`, com os mesmos pesos sm113. O identificador de teste e a janela inicial oculta permitiram executar o WebView2 em perfis isolados. A medição começa ao lançar o executável e exclui o instalador. Ela não representa o desempenho de todas as máquinas ou de uma coleção pessoal com mídias e dicionários.

Cada execução usou uma nova cópia da mesma base sintética v8, com 20.000 cartões, 20.000 exemplos e 100.000 respostas. O teste incluiu a atualização da base e usou uma pasta nova do WebView2. Nas execuções com cache, apenas o estado válido do modelo foi reaproveitado. O teste abriu Cartões assim que possível e solicitou as estatísticas de todo o período. As medianas abaixo vêm de nove execuções alternadas, três por condição, após ensaios preliminares.

| Medida | 0.34.0 | 0.34.1 sem cache | 0.34.1 com cache |
|---|---:|---:|---:|
| Lançamento até o Início utilizável | 6,24 s | 0,95 s | 1,00 s |
| Clique em Cartões até a primeira linha | 3,67 s | 1,27 s | 1,28 s |
| Lançamento até o relatório de 100 mil respostas | 12,09 s | 3,85 s | 3,91 s |
| Lançamento até a contagem exata da fila | 6,25 s | 6,89 s | 2,26 s |
| Pico de memória residente do processo principal | 847 MiB | 385 MiB | 329 MiB |

A abertura deixou de esperar pelo cálculo completo da fila. Na primeira execução, esse cálculo pode terminar mais tarde porque concorre com a abertura do navegador e inclui a gravação do estado. A medição de memória usa `PeakWorkingSet64` do processo do Nagi e exclui os subprocessos do WebView2. O arquivo de cache ocupou cerca de 90 MiB no disco.

As nove execuções registraram 20.000 cartões na fila, 75.000 acertos em 100.000 respostas e 59.999 acertos em 79.999 revisões válidas para retenção. Todas passaram na verificação de integridade do SQLite. Em outro ensaio, o Nagi recuperou um arquivo truncado e produziu os mesmos totais.

### Ensaio com o dobro da coleção

Com 40.000 cartões, 40.000 exemplos e 200.000 respostas, o estado salvo ocupou cerca de 180 MiB. O Início apareceu em 1,27 s sem cache e 1,44 s com cache. A primeira página levou 2,28 s e 1,85 s após o clique. A fila exata levou 33,55 s na primeira execução e 3,81 s na segunda. Ambas mostraram 150.000 acertos e 119.998 acertos em 159.998 revisões válidas para retenção. São duas medições individuais para verificar o reaproveitamento de um estado grande.

## Reconstrução inicial da fila com 40 mil cartões

A medição original de 33,55 s incluiu a inicialização, a atualização da base v8 e o trabalho simultâneo do navegador e das estatísticas. A duração variou entre execuções na mesma máquina.

### Onde o tempo foi gasto

Em uma execução isolada do núcleo da 0.34.1 em modo de produção, com horário e fuso fixos e o mesmo histórico de 200 mil respostas, a contagem levou 12,35 s. A leitura do SQLite levou 0,22 s e a preparação dos dados, 0,08 s. O RWKV-Instant levou 9,41 s para percorrer o histórico e 1,20 s para calcular as probabilidades. A gravação do estado levou 1,40 s. A contagem final levou 0,02 s. Esses valores identificam o trabalho dominante em um ensaio separado. Não há medições de cada etapa na abertura original de 33,55 s.

O modelo precisa ler as respostas em ordem cronológica. Cartões diferentes compartilham estados do baralho, da configuração de estudo e do usuário. A nova implementação conserva essa ordem e distribui entre as threads apenas operações independentes que o modelo já executava em paralelo.

- Ao criar o motor para um histórico de pelo menos 4.096 respostas, o Nagi usa três threads de cálculo se houver quatro processadores lógicos disponíveis ou quatro threads se houver cinco ou mais. Em históricos menores ou máquinas com menos de quatro processadores lógicos, usa até duas threads. Em uma série preliminar, oito threads reduziram a espera pela fila, mas a mediana até a primeira linha do navegador subiu de 2,61 s para 5,78 s.
- O Nagi entrega até 4.096 respostas ou 8.192 consultas por bloco ao modelo. O limite evita cópias temporárias proporcionais ao histórico inteiro. O histórico original continua em memória para validar as atualizações.
- Cada thread reutiliza sua área de trabalho. A projeção de 64 saídas do sm113 usa as instruções AVX2 e FMA quando disponíveis em x64, com a mesma ordem das operações. Nos demais casos permanece o caminho genérico.
- Os estados compactos mantêm o arredondamento a cada resposta. Os estados de precisão integral permanecem em memória durante o bloco e só precisam ser escritos no formato persistente na última atualização de cada entidade.

### Comparação antes da correção das estatísticas

Foram sete execuções sem cache por versão, intercaladas na mesma máquina Windows com 16 processadores lógicos. Cada execução usou um processo novo, o mesmo modelo sm113 e uma cópia da mesma base v8 com 40.000 cartões, 40.000 exemplos e 200.000 respostas. Em cada uma, o teste abriu Cartões e solicitou as estatísticas enquanto a fila era calculada. A tabela mostra medianas.

| Medida | 0.34.1 | Fila otimizada |
|---|---:|---:|
| Lançamento até a contagem exata | 38,97 s | 23,87 s |
| Início visível até a contagem exata | 33,23 s | 20,38 s |
| Clique em Cartões até a primeira linha | 3,03 s | 2,90 s |
| Lançamento até o relatório completo | 8,81 s | 10,77 s |
| Pico de memória residente do processo principal | 682 MiB | 641 MiB |

A mediana até a fila exata caiu 38,8%. O relatório completo ficou disponível mais tarde nessa série. As medições incluem concorrência entre a fila, o navegador e o relatório.

| Tempo até a fila sem cache, em segundos | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 0.34.1 | 39,74 | 18,47 | 17,48 | 40,76 | 43,10 | 24,20 | 38,97 |
| Fila otimizada | 32,69 | 24,26 | 12,37 | 12,93 | 27,12 | 23,87 | 16,93 |

As três primeiras medições formaram a série inicial. Como a variação era alta, a comparação ganhou mais quatro execuções por versão. Para completar o ensaio, duas reaberturas com cache levaram 5,46 s e 13,65 s na 0.34.1 e 5,16 s e 7,42 s na versão otimizada. Os tempos dependem da carga da máquina. A comparação usa coleções sintéticas.

### Precisão

Com o relógio fixo, a comparação com a 0.34.1 produziu as mesmas 30.000 probabilidades e o mesmo estado do modelo, byte a byte. Para os outros 10.000 cartões, a última resposta foi “Errei” e a agenda determina o próximo passo. A fila teve 39.998 revisões e dois cartões novos. A verificação incluiu a leitura do cache anterior. Não houve mudança nos pesos, na precisão, no FSRS-7 ou no formato do arquivo.

Os testes do Nagi comparam o processamento em uma chamada com vários blocos, incluindo empates de horário, mudança de dia, baralhos distintos e novas respostas. As verificações também passaram com o caminho vetorial desabilitado por `FUSHI_RWKV_PORTABLE_KERNELS=1`. O teste independente abaixo confere as projeções e os valores de referência originais do sm113 nas precisões F32 e Int8, usando os pesos distribuídos com o Nagi.

```powershell
$env:FUSHI_RWKV_SMALL_DIR = (Resolve-Path Motores/Core).Path
cargo test --offline --manifest-path src-tauri/vendor/fushi_rwkv/Cargo.toml --lib --test bitexact -- projection_64_matches_column_order_bit_for_bit sm113_matches_upstream_golden_digests
```

## Estatísticas durante a reconstrução na 0.34.2

A medição anterior de 10,77 s incluía o lançamento, a abertura do navegador, o relatório inicial de 30 dias e a troca para todo o período. Para separar essas etapas, o teste agora registra também o instante de cada ação no painel.

A consulta anterior enviava ao navegador campos de apresentação, como exemplos e habilidades, e ordenava o histórico antes de a análise ordená-lo de novo. Além disso, a primeira atualização do relógio podia repetir o cálculo assim que o painel abria. Na base de 200 mil respostas sem metadados, a resposta JSON do SQLite caiu de 41.977.810 para 13.777.811 caracteres (67% a menos). A economia depende do tamanho do contexto registrado em cada resposta.

Agora as estatísticas recebem oito campos por resposta, inclusive o contexto original e os dados da agenda. A análise preserva o histórico anterior ao período para calcular a retenção e ordena por data e identificador. Períodos vazios dispensam essa ordenação. O painel reaproveita cada data local, com o fuso do instante da resposta, e só calcula a mediana de duração e as métricas dos modelos nas abas que as utilizam. O histórico individual e a manutenção continuam recebendo os registros completos.

### Comparação em produção

Foram cinco execuções por versão no Windows, intercaladas e sem cache do modelo. Usamos Vite e Cargo em produção, o mesmo sm113 e cópias isoladas da base v8 com 40.000 cartões, 40.000 exemplos e 200.000 respostas. A coluna intermediária mostra o código com as mudanças na fila antes da correção das estatísticas. A janela de 30 dias estava vazia. A fila ainda estava em cálculo ao clicar em Estatísticas em todas as execuções.

| Mediana | 0.34.1 | Só a fila otimizada | 0.34.2 |
|---|---:|---:|---:|
| Clique em Estatísticas até a visão inicial | 2,75 s | 2,40 s | 1,20 s |
| Troca para todo o período | 0,78 s | 0,57 s | 0,28 s |
| Clique em Estatísticas até o relatório completo | 3,53 s | 3,39 s | 1,45 s |
| Lançamento até o relatório completo | 10,09 s | 9,32 s | 8,01 s |
| Lançamento até a contagem exata da fila | 25,72 s | 12,39 s | 16,10 s |
| Clique em Cartões até a primeira linha | 3,16 s | 3,09 s | 3,72 s |
| Pico de memória do processo principal | 681 MiB | 642 MiB | 631 MiB |

Cada linha tem sua própria mediana. O tempo do clique até o relatório completo caiu 59% em relação à 0.34.1. As cinco medições ficaram entre 1,38 e 2,41 s na 0.34.2 e entre 2,89 e 6,35 s na 0.34.1. As 15 execuções registraram 150.000 acertos em 200.000 respostas e 119.998 acertos em 159.998 revisões válidas para retenção. Todas passaram na verificação de integridade do SQLite.

Os tempos de abertura e de processamento em segundo plano oscilaram. A primeira linha de Cartões apareceu mais tarde na mediana da 0.34.2. A fila terminou antes da 0.34.1, mas depois da versão intermediária. Na 0.34.2, a contagem levou de 12,05 a 52,16 s. Essas variações afetam a medição desde o lançamento. A comparação isolada do painel começa no clique em Estatísticas.

### Histórico recente com previsões

Outro ensaio usou 20.000 cartões e 100.000 respostas com contexto, com atividade nos últimos 30 dias. As previsões foram geradas para o teste e servem para conferir o processamento dos registros. Em cinco execuções por condição, a mediana do clique até o relatório completo passou de 4,55 s com apenas a fila otimizada para 3,60 s na 0.34.2. Os intervalos se sobrepuseram (3,19 a 7,83 s e 1,86 a 4,41 s, respectivamente). O pico mediano de memória do processo principal passou de 593 para 507 MiB.

Nos dez casos, o painel contou 75.000 acertos em 100.000 respostas, 59.999 acertos em 79.999 revisões válidas e os mesmos 80.000 pares de previsões anteriores à resposta. A aba Algoritmos mostrou 75% observados, 85% previstos pelo FSRS-7 e 80% pelo RWKV-Instant. Em uma comparação separada com a 0.34.1, os resultados da análise coincidiram em 24 combinações de seleção e período, incluindo mudanças de fuso, empates, metadados inválidos e períodos vazios.

## Como repetir o teste de produção

Use Windows com Node 24 ou superior, WebView2 e Rust com as ferramentas MSVC. Prepare as [dependências do núcleo](../.github/workflows/windows.yml), inclusive os pesos sm113 em `Motores/Core`. O teste usa o cache local do Cargo com `--offline`. Com as dependências instaladas, execute estes comandos no PowerShell a partir da raiz do projeto.

```powershell
npm run build
.\scripts\test-review-windows.ps1 -Production
.\scripts\test-review-windows.ps1 -Production -Benchmark -CardCount 40000
```

O primeiro teste verifica a integração entre janelas. O segundo cria uma coleção fictícia de 40.000 cartões e 200.000 respostas no esquema atual e abre o aplicativo duas vezes. Sem `-CardCount`, o padrão é de 20.000 cartões. O teste usa uma pasta nova de `.tools` e verifica o modelo sm113, a fila, as estatísticas, a criação do cache e a integridade da base. A pasta é indicada no terminal para inspeção. O ensaio não inclui a atualização de uma base v8 usada na comparação acima. Sem `-Production`, o roteiro usa uma compilação de depuração.

Na conferência do roteiro da 0.34.2 com 40.000 cartões no esquema atual, a fila levou 27,72 s sem cache e 3,55 s ao reabrir. Do clique em Estatísticas até o relatório completo, os tempos foram de 2,27 s e 1,61 s, respectivamente. O roteiro verificou 150.000 acertos em 200.000 respostas e 120.000 acertos em 160.000 revisões válidas. São duas observações individuais em outra base, fora da comparação com a 0.34.1.

- `homeMs` mede o tempo entre lançar o processo e exibir o Início.
- `firstPageMs` mede o tempo do clique em Cartões à primeira linha visível.
- `overviewMs` mede o tempo do clique em Estatísticas até a visão inicial de 30 dias.
- `allTimeMs` mede o tempo adicional para trocar para todo o período. Some os dois tempos para medir o clique até o relatório completo.
- `completeHistoryMs` mede o tempo da primeira linha ao relatório completo, incluindo a abertura do painel e a escolha do período.
- `queueMs` mede o tempo do lançamento à contagem definitiva da fila.
- `queueAfterHomeMs` mede o tempo do Início visível até a contagem definitiva.
- `checkpointBytes` registra o tamanho do arquivo de estado local.
