# Nagi 0.23 · Leitores, processamento e sessões

## Leitura e captura

- Abra **Buscar na obra** com Ctrl+F. Sem consulta, aparecem os dois trechos anteriores disponíveis. No player, **Rever** toca até 30 segundos e para na posição de partida. Com consulta, a busca inclui toda a transcrição, os parágrafos da novel ou as páginas com texto disponível. A normalização aproxima hiragana, katakana e variantes de largura. A busca respeita a composição do teclado japonês.
- Na novel, role até um parágrafo e mude fonte ou orientação. A referência é o trecho do texto. O deslocamento passivo não reposiciona a narração.
- No mangá, consulte uma palavra de um balão e abra **Ajustar quadro**. A sugestão usa as divisões entre quadros. Em páginas sem moldura ou com balões sobrepostos, confira o resultado em **No cartão**. Arraste em qualquer direção ou use as setas nos quatro controles. **Usar quadro** atualiza o rascunho. **Cancelar** mantém o último recorte confirmado. O arquivo original permanece intacto.
- Em vídeo ou escuta, abra a transcrição com T e marque a primeira e a última fala. A ordem dos cliques é livre. Ajuste as margens e ouça o intervalo antes de criar o cartão. O limite de 90 segundos inclui as margens. Em vídeo, escolha o instante da imagem. Uma prévia indisponível permite a tentativa de captura central durante a gravação do cartão.

## Processamento e tempo de estudo

Em **Ferramentas → Fila e pastas**, os contadores acompanham a busca. **Atenção** reúne falhas, interrupções, pendências e arquivos desconectados. **Repetir falhas visíveis** considera somente erros em arquivos conectados entre os resultados já exibidos. A fila mantém a ordem do serviço local e mostra mais 40 registros por vez. A pausa ocorre entre etapas. O atalho do dispositivo abre os ajustes existentes. A preferência por CUDA não garante uso da GPU em cada tarefa. Consulte o detalhe de OCR para ver o dispositivo informado pelo motor.

Em **Progresso → Histórico de imersão**, expanda uma obra e use o lápis para corrigir data, minutos, segundos e observação. A correção mantém capa, nome, estantes e posição. O tempo de escuta exibido fica limitado à duração. Feche o leitor antes de corrigir uma sessão em andamento.

## Verificação

- `npm test` executa os testes puros. No Windows com Edge e `NAGI_BROWSER_TESTS=1`, o teste da coleção também exercita os leitores e a fila com mídia sintética e comandos simulados. A janela de teste não é importada pelo aplicativo.
- `npm run build` valida os tipos e compila a interface. `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib` verifica a contagem sobreposta e as correções em SQLite.
- Para validar no equipamento de uso, abra um mangá em página dupla, recorte um balão da segunda página e confira a imagem no cartão. Teste também um vídeo com três falas, uma faixa de áudio alternativa e atraso de legenda, uma novel com narração e uma tarefa de OCR na GPU disponível.
