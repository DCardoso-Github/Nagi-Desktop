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

## Como repetir o teste de produção

Use Windows com Node 24 ou superior, WebView2 e Rust com as ferramentas MSVC. Prepare as [dependências do núcleo](../.github/workflows/windows.yml), inclusive os pesos sm113 em `Motores/Core`. O teste usa o cache local do Cargo com `--offline`. Com as dependências instaladas, execute estes comandos no PowerShell a partir da raiz do projeto.

```powershell
npm run build
.\scripts\test-review-windows.ps1 -Production
.\scripts\test-review-windows.ps1 -Production -Benchmark
```

O primeiro teste verifica a integração entre janelas. O segundo cria uma coleção fictícia no esquema atual e abre o aplicativo duas vezes. O teste usa uma pasta nova de `.tools` e verifica o modelo sm113, a fila, as estatísticas, a criação do cache e a integridade da base. A pasta é indicada no terminal para inspeção. O ensaio não inclui a atualização de uma base v8 usada na comparação acima. Sem `-Production`, o roteiro usa uma compilação de depuração.

- `homeMs` mede o tempo entre lançar o processo e exibir o Início.
- `firstPageMs` mede o tempo do clique em Cartões à primeira linha visível.
- `completeHistoryMs` mede o tempo da primeira linha ao relatório completo, incluindo a abertura do painel e a escolha do período.
- `queueMs` mede o tempo do lançamento à contagem definitiva da fila.
- `checkpointBytes` registra o tamanho do arquivo de estado local.
