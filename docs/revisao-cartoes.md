# Cartões, revisão e estatísticas

Guia do Nagi Desktop 0.34.0 para Windows x64. Para estudar no celular, exporte uma sessão HTML e importe o arquivo JSON de respostas no computador.

## Como usar

### 1. Escolher um baralho

Em **Revisão**, abra um baralho. A tela separa os disponíveis antes dos limites, as vagas do dia e a quantidade da sessão. Os totais da coleção servem para consulta. A revisão agendada usa o nome exato, inclusive ao abrir uma obra, retomar ou vir de uma busca. Assim, escolher `Vocabulário` deixa de fora `Vocabulário::Kanji`. Um baralho vazio ou inválido nunca inicia uma revisão da coleção inteira.

Os limites de novos e de revisões são diários. Um retorno curto de um cartão já contado no dia dispensa outra vaga. O limite por sessão restringe o número de respostas. Com 20 vagas de novos e 12 já apresentados, restam 8 antes de outras restrições. A ordem de apresentação atua antes do corte.

### 2. Histórico e atualização de perfil

O núcleo cria cinco tabelas complementares em transação. `card_study` guarda correção de nível, sinalizador, favorito e adiamento. `review_context` liga à resposta o baralho, a sessão, o fuso, o instante, a política, a meta, o estado anterior e previsões disponíveis. `review_void` registra cancelamentos duráveis. `study_undo` conserva os últimos oito lotes locais para reversão com conferência dos valores. `offline_context` preserva as opções de estudo no momento da exportação para o celular.

Em um perfil SQLite v8 anterior, a primeira atualização grava e verifica uma cópia `study-antes-das-revisoes-*.sqlite` antes da extensão. Bancos anteriores à v8 mantêm a cópia do fluxo de atualização existente. Foi testada a reabertura de uma base v8 de ensaio sem as cinco tabelas e a restauração da cópia em outra pasta. Não houve migração do perfil pessoal.

Para recuperar, feche todas as janelas e preserve o perfil inteiro, inclusive mídia e arquivos auxiliares do SQLite. Abra uma cópia em ambiente isolado e valide a integridade e a contagem de respostas. Reconcilie as mudanças posteriores antes de substituir qualquer coleção. Uma cópia antiga pode ter respostas que já foram desfeitas.

### 3. Ordenar apenas os novos

Abra **Opções → Ordem de estudo** no baralho. Escolha **Cartões novos**, **Desempate** e, para JLPT ou frequência, o sentido. A prévia mostra os primeiros termos e a cobertura. Salve as opções. Há também ordem de criação, inversa e aleatória por dia. Os baralhos sem opção própria usam a configuração herdada. O padrão de criação existente foi mantido.

Uma combinação útil é JLPT N5 → N1 com as mais frequentes primeiro dentro de cada nível. Um cartão N5 estimado participa com os outros N5. Um N5 sem frequência vem no fim dos N5. Cartões sem nível aparecem após todos os níveis, inclusive na ordem inversa. Empates finais usam criação e identificador.

A precedência do nível é correção manual, referência do Nagi, classificação do dicionário e estimativa disponível. Use **Automático** para remover a correção. A classificação suplementar não muda a trilha de referência. As estimativas de nível podem continuar dependendo dos dicionários habilitados. A frequência da fila tem índice próprio.

A primeira resposta, inclusive **Errei**, encerra a ordenação de novo. O FSRS-7 atualiza a memória e os intervalos. O RWKV-Instant pode decidir a disponibilidade, respeitando o tempo mínimo. Se faltar previsão, vale a data do FSRS. O erro usa o passo curto configurado. A lista de novos jamais altera os vencimentos gravados.

### 4. Frequência lexical offline

O Nagi usa a [Shiberu Japanese Word Frequency List 2026](https://shiberu.app/japanese-frequency-list), de Shiberu, sob [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). O [método e os créditos](../THIRD_PARTY/Shiberu-2026.txt) e a [licença](../THIRD_PARTY/Shiberu-LICENSE.txt) acompanham o projeto. **Como funciona a frequência** também exibe os créditos no aplicativo.

A edição combina páginas da web, conversas e comentários escritos, legendas e enciclopédia. O Nagi usa uma só lista com lemas e variantes consolidados. A composição prévia reduz a necessidade de fazer médias entre posições de dicionários que contam unidades diferentes. A cobertura e a concordância abaixo justificam o uso como aproximação geral. Não houve ajuste de pesos com as bases de avaliação. As referências podem compartilhar domínios ou textos com as fontes da lista. Não há garantia de independência textual.

O gerador confere o SHA-256 do arquivo compactado, as 80 mil posições, normaliza as formas com NFKC e descarta colisões, leituras concorrentes da referência e alguns homógrafos frequentes. O índice tem 113.537 formas. A consulta é lexical por grafia, com verificação de leitura quando consta da referência. Nomes identificados como JMnedict, cartões de gramática e kanji isolado do tipo kanji ficam fora. Posição menor significa maior frequência. 分かる e わかる compartilham posição, 橋 e 箸 permanecem separados e 生 fica sem posição. A frequência na obra continua sendo outra medida.

A lista não é um desambiguador de sentidos. Há expressões sem entrada, grafias homônimas e possíveis correspondências equivocadas. A diferença de posição entre registros não equivale a erro de tradução.

| Trilha | Grafias encontradas | Total |
|---|---:|---:|
| N5 | 550 | 674 |
| N4 | 558 | 630 |
| N3 | 1.520 | 1.659 |
| N2 | 1.621 | 1.778 |
| N1 | 2.843 | 3.070 |
| Total | 7.092 | 7.811 |

A cobertura de 90,8% mede a grafia cadastrada antes das restrições adicionais por leitura ou tipo. Em uma inspeção de quatro verbetes por nível, nas posições de 5%, 35%, 55% e 95% de cada lista, 18 das 20 grafias tiveram associação plausível, incluindo 答 → 答え e さわやか → 爽やか. 際 e 先に ficaram sem posição. よく aceita vários usos e 大部 merece cautela por leitura. A amostra pequena não permite estimar precisão por sentido.

#### Comparação por registro

As três bases a seguir foram usadas só para avaliação. Os textos e as listas de validação não entram no aplicativo.

| Referência | Encontradas na interseção com a trilha | Lemas comparados | Pares na mesma ordem | Encontradas fora da trilha | Pares na mesma ordem fora da trilha |
|---|---:|---:|---:|---:|---:|
| [BCCWJ, escrita](https://repository.ninjal.ac.jp/records/3235) | 5.934/5.963 | 5.931 | 86,61% | 10.889/12.501 | 71,91% |
| [CEJC, conversa](https://www2.ninjal.ac.jp/conversation/cejc/cejc-wc.html) | 5.360/5.368 | 5.358 | 77,91% | 10.728/14.318 | 66,48% |
| [Jiten, mídia](https://jiten.moe/frequency-dictionaries) | 6.321/6.768 | 6.298 | 76,00% | 8.298/13.351 | 64,62% |

O teste usa grafia e leitura normalizada comuns, exclui leituras ambíguas na referência de comparação, seleciona a melhor posição por lema consolidado e descarta pares empatados. A amostra externa usa entradas até a posição 20 mil de cada referência, excluindo grafias da trilha. São 17.581.366, 13.885.958 e 19.829.249 pares internos, respectivamente. As diferenças acentuadas incluem こと na escrita, うん na conversa e だって na mídia. A segmentação e a grafia de referência variam. A concordância externa mais baixa recomenda cautela ao usar a ordem para estudar uma obra específica.

Para regenerar, execute `node scripts/frequency.mjs caminho/ja-frequency-2026.tsv.gz` com a [edição 2026](https://shiberu.app/data/frequency/ja-frequency-2026.tsv.gz). Para avaliar, use `node scripts/evaluate-frequency.mjs pasta`. A pasta deve conter `bccwj.tsv` da lista de unidades curtas 1.1, `cejc.tsv` da edição 202209 e `jiten.csv` com Word, Form e Rank, em UTF-8. As assinaturas impressas pelo avaliador identificam a amostra.

| Arquivo de avaliação | SHA-256 |
|---|---|
| bccwj.tsv | `59cc5d3e0961f130b073a17736e8ff4c5f0f63bd759e27e3c7cd0d96e79f4443` |
| cejc.tsv | `523f71c2ee5065cf5852dab4a0d97fefe2379fd2c9f4271ca6ba922094429e3e` |
| jiten.csv | `0146c82549d74618b46b61e3a30dd74039738dbf4f643fa350fc464e71d80774` |

### 5. Navegar e editar

Em **Cartões → Explorar**, a operação usa os cartões marcados ou o resultado da busca. A seleção inclui páginas diferentes. Os comandos disponíveis incluem personalizar colunas, investigar duplicados e campos incompletos, salvar a consulta, ver detalhes, substituir texto, classificar em lote, revisar, treinar e explorar estatísticas.

| Consulta | Resultado |
|---|---|
| `is:new (level:N5 OU level:N4) freq:1..5000` | Novos desses níveis entre os cinco mil mais frequentes |
| `errors7:>=2 -is:suspended` | Pelo menos dois erros em sete dias, excluindo suspensos |
| `is:duplicate OU is:incomplete` | Possíveis duplicatas ou lacunas |
| `level:estimated -flag:none` | Nível estimado e sinalizador |
| `origin:manual` | JLPT corrigido |
| `freq:none` | Sem posição de frequência |
| `r:<85 d:>6` | Lembrança FSRS abaixo de 85% e dificuldade acima de 6 |

Duplicatas usam tipo, palavra e leitura. Confirme o sentido antes de editar. **Colunas** permite ocultar e reordenar. Arraste o lado direito do cabeçalho para ajustar a largura. Em **Classificar em lote**, escolha JLPT, sinalizador ou favorito. Em **Localizar e substituir**, a troca é literal, sensível à caixa, em termo, leitura, definição ou observações. A edição do texto de uma definição ou observação formatada substitui sua formatação por texto simples. A prévia mostra até 50 diferenças e a contagem total. **Desfazer lote** verifica se o resultado ainda é o mesmo e restaura também a formatação anterior. Uma edição concorrente bloqueia a reversão de todo o lote.

Uma busca salva é reavaliada ao ser aberta. A seleção para estudo é enviada por identificadores entre janelas. Em uma lista com 30 cartões de um baralho, todos ativos e 8 elegíveis, **Revisar agora** oferece os 8, **Treinar** usa os 30 e **Estatísticas** recebe os 30. A sessão guarda os IDs e reavalia a disponibilidade. Se o primeiro julgamento for **Errei**, o cartão pode voltar no passo curto mesmo que tenha saído do filtro de novos.

### 6. Desfazer e sincronizar

Na revisão ou no resumo use **Desfazer** ou **Ctrl+Z**. A transação valida cartão, baralho, sessão e posição da resposta, remove a nota efetiva e refaz a agenda do cartão. Desfazer a primeira nota devolve o cartão a novos e libera a vaga. A resposta corrigida ganha um identificador novo. Uma resposta posterior já conhecida bloqueia a correção daquele cartão.

Uma nota cancelada permanece identificada em `review_void`. Entregas repetidas, fora de ordem e reimportação de um pacote anterior são ignoradas para essa nota. Se uma resposta offline posterior dependia dela, o Nagi preserva o julgamento posterior, registra a decisão original no contexto, recalcula o estado dependente e invalida as previsões afetadas. O histórico sinaliza a reconstrução. Os testes exercitam os dois sentidos da entrega.

| Canal | Compatibilidade e evidência |
|---|---|
| Manifestos de sincronização | A leitura aceita v1 e v2. Cancelamentos usam v2. Teste em dois perfis SQLite com o código de mesclagem, sem credenciais reais. |
| Pacote de intercâmbio | `nagi/1` preservado na ausência de cancelamentos. `nagi/2` transporta as correções. Testada a sequência antigo, corrigido, antigo. |
| HTML offline | Desfazer também no fim da sessão, recarregar e salvar. A primeira versão sem correções usa v1. Com correções, o JSON v2 inclui cancelamentos e número de revisão por cartão. Validado no Edge e no importador Rust. |
| Android nativo | O aplicativo nativo foi descontinuado. Use uma sessão HTML gerada nesta versão. |

Uma versão antiga pode recusar os novos formatos. Mantenha os arquivos de ambos os dispositivos até conferir a convergência. O cancelamento durável cobre a sincronização de notas. Desfazer um lote de edição é uma proteção local separada.

### 7. Durante a revisão

O menu **Mais** reúne cronômetro, lembrança, atalho do menu, edição, favorito, sinalizador, nível, histórico e curva. O atalho inicial é **M**, com opções **I** e **E**. O cronômetro pausa durante a consulta, no menu, na edição e enquanto a janela está oculta. Adiar usa a próxima meia-noite local e mantém o vencimento calculado. Suspender requer reativação. A curva do FSRS mostra probabilidades ao longo dos dias. A estimativa do Instant na fila pode ter horizonte diferente.

O resumo exibe quantidade de respostas, cartões distintos, erros e tempo. **Treinar erros** reapresenta cartões que receberam notas de erro válidas na sessão. O treino livre mantém agenda, histórico avaliado, metas e contadores.

### 8. Visão geral e detalhamento

Em **Progresso → Revisões** ou **Cartões → Explorar → Estatísticas**, filtre por período, baralho, nível, faixa de frequência, tipo e obra.

- **Visão geral** reúne respostas, cartões distintos, tempo, acerto geral, retenção e agenda de sete dias. A agenda usa vencimento e adiamento antes de limites e da elegibilidade do Instant.
- **Atividade** detalha o calendário, horários, botões, mediana de tempo, etapas e recuperação após erro. O calendário do histórico completo mostra os últimos 365 dias.
- **Memória** separa jovens e maduros, compara meta, retenção e previsão disponível, mostra intervalos, dificuldade, lembrança atual e S90. S90 estima em dias quando a lembrança chega a 90%. A estabilidade interna é exibida no histórico.
- **Diagnóstico** permite abrir erros recorrentes, repetições por estabilidade e cartões de maior tempo acumulado. Os grupos clicáveis voltam ao navegador com os IDs correspondentes.

O acerto geral conta toda resposta efetiva acima de Errei. A retenção considera a primeira revisão válida de cada cartão no dia local, com contexto anterior e intervalo aplicado de pelo menos um dia. O valor de 21 dias separa os maduros. Uma falha seguida de sucesso um minuto depois conta duas respostas, um acerto geral e uma falha de retenção. O treino e as notas canceladas ficam fora. Histórico sem etapa conhecida fica separado. Os filtros por coleção usam o baralho e as classificações atuais. O cálculo por dia usa o deslocamento local gravado quando disponível.

### 9. Comparação dos algoritmos

Em **Algoritmos**, as previsões registradas antes da nota precisam coincidir em tentativa e instante alvo. O núcleo consulta FSRS-7 e, quando disponível, o RWKV-Instant sm113 int8 para esse instante. Uma previsão da fila para o fim do dia não substitui uma probabilidade no momento da nota. A tela mostra elegíveis entre dias, cobertura, versões incompatíveis, dados ausentes, divergências de histórico ou de horizonte e registros recalculados. O aplicativo usa modelos fixos. Não há ajuste de pesos durante a avaliação nem imputação de previsões antigas.

- **Log Loss** é a média do logaritmo negativo da probabilidade do resultado observado, com piso numérico de 10⁻¹⁵.
- **RMSE por faixas** usa a raiz da média ponderada dos quadrados das diferenças entre previsão média e frequência observada. Há 20 faixas exponenciais.
- **UM+** agrupa a diferença assinada RWKV menos FSRS em passos de cinco pontos percentuais e mede o erro agregado de cada modelo nesses mesmos grupos.

O painel de calibração exibe previsão, lembrança observada, diferença em pontos percentuais e tamanho da amostra. Exemplo de controle com previsão de 90% e 82 acertos em 100 tentativas produz excesso de 8 pontos. Faixas com menos de 20 tentativas recebem um alerta. As mesmas tentativas alimentam ambos os modelos. A comparação não altera o algoritmo ativo.

### 10. Simular e conferir

Escolha um baralho em **Simulação**, ajuste os novos por dia e use **Comparar**. Os padrões iniciais são 10 e 20. Cada cenário roda o FSRS-7 por 30 dias em cinco trajetórias com sementes de 20 a 24, mesma coleção inicial e mesma meta. A faixa de minutos é a amplitude observada nas cinco médias diárias, sem interpretação de intervalo de confiança. A tabela apresenta a primeira trajetória. Cancelar interrompe a sequência entre trajetórias e descarta resultados tardios.

O modelo inicia dias completos, aplica limite de revisões, atraso, intervalo máximo e retorno após falha. Assume **Bom** para introduções e retornos curtos. O tempo usa a mediana observada no recorte ou 10 segundos por resposta na ausência de dados. Lembrados corresponde à soma arredondada das probabilidades ao final do dia. São estimativas FSRS, sem simular a política do Instant nem todas as escolhas do estudante.

Havendo estado anterior suficiente, a conferência retrospectiva usa uma coorte fixa de cartões já estudados antes dos últimos 30 dias. A consulta de entrada corta o histórico antes da janela. As respostas posteriores entram apenas na conferência. O recorte e as opções são atuais. A simulação deixa banco, preferências e sessão intactos.

## Verificação local

A suíte TypeScript e JavaScript com Edge habilitado passou em 333 testes de 61 arquivos. A suíte Rust teve 151 aprovações e 10 testes ignorados pelo comando padrão. O ensaio de desempenho ignorado por padrão foi executado separadamente. A compilação TypeScript/Vite, a navegação no Edge, a interface com ponte simulada, o teste de HTML offline e o ensaio nativo de duas janelas também foram executados.

| Procedimento | Como reproduzir no Windows |
|---|---|
| Frontend e testes | `npm run build` e `npm test` com `NAGI_BROWSER_TESTS=1` |
| Núcleo | `cargo test --locked --offline --manifest-path src-tauri/Cargo.toml --lib` com cache preparado, TEMP curto, FFmpeg e modelo sm113 disponíveis |
| Interface | `node scripts/test-v01.mjs`, `node scripts/test-navigation.mjs` e `node scripts/test-offline-undo.mjs` com `NAGI_CHROMIUM_PATH` apontando para o Edge |
| WebView2 nativo | `./scripts/test-review-windows.ps1` após a compilação web. Usa um perfil novo em `.tools`, Node com SQLite, um processo de depuração e duas janelas do aplicativo |
| Cálculos e seleção | `node scripts/benchmark-study.mjs` |
| Carga de dados | Mesmo comando do núcleo seguido por `measure_home -- --ignored --nocapture`. Combinar `NAGI_BENCH_ACTION` em `homeSummary` ou `snapshot` com `NAGI_BENCH_CLIENTS` em 1 ou 3 |

O teste WebView2 cria dois baralhos, faz uma correção de JLPT em lote e a desfaz. Em seguida envia uma seleção à janela principal, registra uma nota, desfaz no resumo, corrige, confere o banco, simula e abre o grupo de memória no navegador. Em uma segunda seleção de 30 cartões, dos quais 22 estavam adiados, o teste conferiu as ofertas de revisão de 8, treino de 30 e estatísticas de 30, bem como o total de 8 na janela da sessão. O treino manteve os 30 cartões mesmo com uma cota de 3 respostas por sessão de revisão. Os registros são fictícios.

### Escala

Mediana de 30 amostras em milissegundos. Os testes Rust usaram compilação de teste sem otimizações. Com três clientes o tempo inclui a conclusão da última solicitação. Os números não representam a latência do instalador em produção.

| Cartões / respostas | Início, 1 cliente | Início, 3 clientes | Coleção, 1 cliente | Coleção, 3 clientes |
|---|---:|---:|---:|---:|
| 50 / 250 | 9 | 16 | 29 | 30 |
| 8.000 / 40.000 | 218 | 304 | 2.274 | 1.735 |
| 20.000 / 100.000 | 519 | 885 | 6.670 | 7.229 |

A coleção inteira no maior caso transferiu 31,9 MB por cliente. O resumo levou 0,92 MB. O percentil 95 do conjunto de três leituras completas chegou a 20,37 s. Houve compilação e testes concorrentes na mesma máquina. A comparação entre 1 e 3 clientes não é um ensaio controlado de escalabilidade. A abertura usa o resumo leve. O painel detalhado ainda lê o histórico da coleção. Uma melhoria futura é paginar ou agregar no núcleo para reduzir o custo de transferência.

Em memória no Node, com 20 mil cartões e 100 mil respostas sintéticas com previsões, a mediana foi 9,1 ms para ordenar os novos, 2,1 ms para reconstruir a seleção por IDs e 270,6 ms para calcular as estatísticas. Os percentis 95 foram 10,1 ms, 3,0 ms e 371,8 ms, respectivamente. O ensaio não inclui renderização nem o trânsito real entre processos.

### Referências de produto e cálculo

- A separação da ordem de introdução e da fila agendada segue as [opções de baralho do Anki](https://docs.ankiweb.net/manual/deck-options#display-order). A [busca](https://docs.ankiweb.net/manual/searching) e o [navegador](https://docs.ankiweb.net/manual/browsing#columns) orientaram os filtros e as colunas.
- A definição de retenção foi comparada com as [estatísticas do Anki](https://docs.ankiweb.net/manual/stats#true-retention-table). O Nagi explicita suas regras para intervalos de aprendizagem e registros sem contexto.
- A comparação foi orientada pela [versão 128 de JSchoreels](https://github.com/JSchoreels/anki/releases/tag/26.11b1%2Bfsrs7.build.128), pelas [métricas do painel RWKV](https://github.com/JSchoreels/anki/blob/26.11b1%2Bfsrs7.build.128/qt/aqt/rwkv_metrics.py#L98-L129) e pela [documentação do Fushi](https://fushi.moe/faq/stats.en). Não foi verificada equivalência numérica com uma coleção importada no fork.
- O [simulador do Anki](https://docs.ankiweb.net/manual/deck-options#the-simulator) serviu de referência para o planejamento da carga. Os cenários desta versão são aproximações do Nagi.

### Compatibilidade e limites da validação

Atualize todos os computadores antes de desfazer uma resposta em uma coleção sincronizada. Exporte uma nova sessão HTML para o celular. Guarde uma cópia do perfil antes da atualização.

Os testes usaram perfis separados e registros fictícios. A validação local cobre a migração, a restauração e a mesclagem entre perfis. Ficam fora dela a autenticação em uma conta real do Google Drive, a atualização de um perfil pessoal e o acompanhamento estatístico de longo prazo.
