# Leitores e seleção de trechos

## Vídeo e anime

Nos ajustes, **Geral** reúne reprodução e acesso às faixas. **Legendas** cuida da tipografia e do atraso. **Recorte** permite conferir o início e o fim da fala e ouvir a prévia. A transcrição oferece busca e seleção de um intervalo de falas. A prévia e a extração usam o mesmo intervalo, com o deslocamento da legenda e as margens escolhidas.

O recorte guarda a revisão da obra, a posição, a faixa de áudio e a seleção. Uma operação repetida com o mesmo identificador pode retomar o resultado sem criar outro exemplo. Um erro antes da confirmação descarta os arquivos temporários.

[Vídeo](../prints/E4-video.png) · [Faixas](../prints/E4-faixas.png) · [Legendas](../prints/E4-legendas.png) · [Transcrição](../prints/E4-transcricao.png) · [Recorte](../prints/E4-recorte.png)

## Livro e audiolivro

Os painéis separam leitura, tipografia e sincronização. A barra de áudio concentra deslocamento de dez segundos, reprodução, volume, velocidade e acompanhamento da narração. A frase em foco pode seguir a leitura. Mover o ponteiro sobre um caractere não muda sua cor. Posicione o ponteiro e pressione **Shift** para consultar.

[Livro](../prints/E4-livro.png) · [Tipografia](../prints/E4-tipografia.png) · [Narração](../prints/E4-narracao.png) · [Sincronia](../prints/E4-sincronia.png) · [Escuta](../prints/E4-escuta.png)

## Dicionário

As acepções têm numeração visível mesmo antes da seleção. O conteúdo importado passa pelo formatador compartilhado, que trata leituras sobre kanji, cabeçalhos gramaticais, exemplos e referências técnicas. A conferência local por amostragem abrangeu 270 entradas de 20 fontes. Ainda é necessário verificar novos formatos de dicionário à medida que forem instalados.

[Dicionário](../prints/E4-dicionario.png) · [Conferência](../prints/E4-conferencia.png) · [Origem](../prints/E4-origem.png)

## Como verificar

- Usar `npm test` e `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib` com os motores locais no PATH. Os testes de mídia criam arquivos de ensaio e verificam a faixa, o intervalo, a recuperação após falha e a repetição da operação.
- No Windows, executar `$env:NAGI_BROWSER_TESTS='1'` e `npm test -- scripts/collection.test.mjs`. O Edge testa a interface com dados de demonstração. A comunicação com o núcleo nativo é simulada nesse ensaio.
- Na validação manual, testar um vídeo com duas faixas, uma frase no limite de capítulo e um livro em escrita vertical. Conferir a prévia, salvar o cartão e ouvir novamente após reiniciar.
