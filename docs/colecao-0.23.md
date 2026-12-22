# Coleção · prévia da Nagi 0.23.0

## Testar o percurso

Use uma coleção de teste. O instalador da prévia compartilha o identificador de perfil das versões estáveis.

1. Em **Início**, use **Continuar** para retomar a última sessão. Com uma série nova, confira a parte indicada em **Começar**.
2. Em **Biblioteca**, alterne entre capas e lista. Combine a pasta, a situação e o filtro de mídia. Confira o resultado de uma busca por título japonês e por um dos volumes.
3. Abra **Importar em lote**. Inclua uma pasta ou arquivos. Escolha entre copiar os arquivos para a biblioteca e manter o vínculo com os originais. Ao manter na origem, os arquivos precisam continuar acessíveis.
4. Confira o formato de cada EPUB e a indicação de onde vieram o título e a numeração. Para corrigir um grupo de uma vez, edite um título e aplique aos demais arquivos. A ação considera o mesmo título inicial, a pasta e o formato. Títulos já editados individualmente têm prioridade.
5. Use **Só pendências** para resolver conflitos ou desmarcar os itens afetados. **Ordenar por parte** apenas muda a exibição. Arquivos idênticos contam uma vez. Uma cópia já na lixeira permanece lá.
6. Confirme o lote. Se interromper após a confirmação, abra **Importar em lote → Retomar lote**. Confira os arquivos pendentes e importe novamente. Descartar as pendências mantém os itens concluídos.
7. No resultado, abra **Ver obra**. Para reverter uma importação antes de sair do resultado, use **Desfazer lote** e confira a lista. Os itens selecionados nessa prévia vão para a lixeira e podem ser restaurados.

### Corrigir volumes invertidos

Abra a ficha da série e escolha **Organizar partes**. Ordene por arquivo e compare os nomes com as posições de leitura. Use **Sugerir pelos arquivos** se os nomes contêm os números corretos. Corrija manualmente o que faltar e confira as diferenças antes de salvar. Na troca 1 ↔ 5 e 2 ↔ 4, deixe o volume 3 como está. **Salvar numeração** fica indisponível enquanto houver números repetidos na mesma edição e temporada.

A organização altera a numeração lógica. As posições, os cartões e o histórico continuam associados aos IDs das obras. Para um arquivo indisponível, use **Reconectar** e selecione um arquivo com a mesma extensão e conteúdo do original.

## Dados e recuperação

- O perfil SQLite recebe as tabelas adicionais `library_decisions` e `import_drafts`. Uma decisão guarda a parte confirmada, a origem do arquivo e o lote. Obras sem decisão continuam usando os dados anteriores e a identificação local.
- A análise lê arquivos sem copiá-los. A confirmação confere o conteúdo novamente. A prévia de destino mostra a categoria e o nome proposto. A pasta física pode ter um nome adaptado aos limites do Windows ou a colisões.
- O ponto de recuperação é local e começa ao confirmar a importação. Cada obra é gravada em uma transação. Na retomada, a Nagi cruza o lote com os identificadores e o conteúdo gravados, incluindo o estado da lixeira. A lista em edição antes da primeira confirmação é temporária.
- Correções de várias partes compartilham uma transação. Uma edição concorrente invalida a operação e exige reabrir a ficha. A numeração confirmada tem prioridade sobre a leitura posterior de nomes e sugestões do catálogo.

## Como validar em desenvolvimento

| Camada | Verificação |
| --- | --- |
| Regras de coleção | `npm test -- src/collectionFlow.test.ts` cobre a ordem de cinco volumes, a separação por formato, a edição por grupo, as temporadas, os filtros e os repetidos. |
| Interface | Em um Windows com Edge, defina `NAGI_BROWSER_TESTS=1` e rode `npm test -- scripts/collection.test.mjs`. O teste usa um servidor local e uma ponte Tauri simulada. |
| Persistência | `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib reviewed_imports_are_bound_to_content_and_swaps_are_atomic` usa arquivos temporários e reabre o banco real de teste. |
| Distribuição | O fluxo do Windows compila o instalador e atualiza uma instalação isolada da 0.22.0. Confere o executável e um marcador de perfil. A publicação ocorre pela main. |

Antes de promover a prévia, valide uma coleção de teste com EPUBs de texto e imagens, um vídeo com legenda externa e um audiobook, além de uma pasta em unidade removível. Confira o retorno do leitor, o OCR, o áudio e a abertura da origem de cartões antes e depois de corrigir a numeração. O teste do Edge não substitui esse ensaio no aplicativo empacotado.
