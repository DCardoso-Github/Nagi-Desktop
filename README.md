<img align="right" src="src-tauri/icons/128x128.png" width="72" alt="">

# Nagi Desktop

Biblioteca pessoal de imersão em japonês para Windows. Leia ou assista a uma obra, consulte uma palavra com Shift e guarde a frase em um cartão de revisão.

**[Baixar o instalador para Windows x64](https://github.com/DCardoso-Github/Nagi-Desktop/releases/download/v0.22.4/Nagi-Desktop-0.22.4-x64-setup.exe)** · [Android](https://github.com/DCardoso-Github/Nagi-Mobile) · [Extensão do Edge](https://github.com/DCardoso-Github/Nagi-Web)

## Novidades da versão 0.22.4

A correção 0.22.4 permite ao OCR e ao alinhador encontrar as bibliotecas CUDA do próprio Nagi no Windows. Se você instalou as bibliotecas na 0.22.3, use **Testar e ativar GPU**.

- O menu fica no topo. **Cartões** (Ctrl+B) e **Dicionários** abrem em janelas próprias. Ctrl+K continua disponível para buscar comandos.
- Em **Imersão → Adicionar obra → Importar em lote**, combine arquivos ou inclua pastas e subpastas. Revise os títulos e desmarque itens antes de copiar. A verificação de conteúdo evita duplicatas e preserva a lixeira. Em **Escuta**, uma seleção de capítulos continua criando um único audiobook.
- O leitor reconhece volumes como `作品（２）`. Nas capturas de mangá, use Shift sobre o balão para recortar o quadro. Páginas sem separadores claros usam um recorte aproximado. Use **OCR do balão** para delimitar a área manualmente.
- Em **Ajustes → Dados**, organize os anexos antigos em **media → Cartões → Baralho → Sub-baralho → Cartão**. A opção de separar arquivos do Anki sem vínculo mantém esses arquivos em **media → Sem vínculo → Anki**.
- Em **Cartões**, edite a definição e a nota pessoal com texto rico. Para preencher arquivos ausentes, selecione cartões e use **Adicionar áudio**. A palavra usa pronúncias do acervo local com leitura correspondente. A frase usa o [VOICEVOX](https://github.com/VOICEVOX/voicevox_core) local. Instale e teste em **Ajustes → Pronúncia**. Ao compartilhar as vozes geradas, dê os créditos **VOICEVOX:四国めたん** ou **VOICEVOX:ずんだもん** conforme a [voz escolhida](https://github.com/VOICEVOX/voicevox_vvm).
- Em **Ferramentas → Mangás → Processamento local**, use **Configurar GPU automaticamente** para instalar as bibliotecas CUDA privadas e testar o OCR. O Nagi prioriza a GPU NVIDIA em OCR e no alinhamento Qwen3 quando há memória disponível. A transcrição com CUDA usa o pacote SubThx compatível. Os demais motores mantêm a CPU.

## Primeiro uso

1. Execute o instalador e abra o Nagi. Ele instala o player, as ferramentas de mídia e o motor de revisão. Em computadores que precisam do WebView2, o instalador baixa o componente da Microsoft.
2. Em **Imersão → Adicionar obra**, escolha uma mídia. O Nagi guarda uma cópia na sua biblioteca e permite retomar a última posição.
3. Em **Dicionários**, importe os seus arquivos de dicionário. Quem possui acesso ao acervo privado pode usar **Configurações → Componentes → Abrir download privado**. Baixe `Nagi-Dados.json` e todas as partes do grupo escolhido, depois use **Instalar da pasta**. O Nagi confere a integridade dos arquivos e oferece a restauração dos dicionários em perfis com acervo vazio. A pronúncia tem instalação independente.
4. Em **Revisar → Baralhos prontos**, escolha **Baixar Vocabulário** ou **Baixar Gramática**. O download usa o navegador conectado ao GitHub. Depois, **Instalar arquivo** adiciona o baralho escolhido e seus sub-baralhos à coleção. Você também pode começar criando seus próprios cartões durante a imersão.

## Atualizações no Windows

Quem usa a versão 0.22.0 deve executar o instalador acima, mantendo a instalação anterior. A partir da 0.22.1, o Nagi procura e baixa novas versões estáveis do GitHub ao abrir, ao reconectar e a cada quatro horas. Clique no aviso e em **Instalar e reiniciar** quando concluir sua leitura ou processamento. Em **Configurações → Sobre**, é possível desativar o download automático ou verificar agora. O Nagi confere o endereço oficial, o tamanho e o SHA-256 fornecido pelo GitHub antes de executar o instalador. A instalação preserva os dados no perfil do Windows. A verificação depende da conta que publica no GitHub. O instalador ainda não possui assinatura Authenticode.

## Biblioteca e dados

O local padrão é `%LOCALAPPDATA%\local.nagi.immersao`. Em **Configurações → Dados**, confira os caminhos ativos. **Organizar biblioteca** agrupa as cópias antigas em `Biblioteca\Tipo\Obra` e mantém o vínculo com cada episódio, volume, legenda e narração. As novas importações já usam a estrutura. Os arquivos de origem permanecem intactos.

**Alterar pasta** cria uma subpasta `Nagi` no destino escolhido, copia e verifica os arquivos do perfil, ajusta os caminhos internos e reinicia. Reserve espaço para a cópia completa. O perfil anterior fica preservado. Se a unidade estiver desconectada, reconecte-a antes de abrir. O WebView e a referência à pasta ativa permanecem no perfil local do Windows.

## Lixeira

Abra **Lixeira** no menu superior ou pela busca de comandos. Os cartões excluídos com o baralho ficam agrupados em **Todos**. Em **Ver cartões**, pesquise e selecione apenas os que deseja recuperar. Use **Restaurar** para devolvê-los à coleção ou **Apagar** para conferir a exclusão definitiva. **Esvaziar lixeira** abrange obras, baralhos e cartões e requer confirmação. A exclusão de uma obra preserva os arquivos de origem e os cartões associados. Pastas monitoradas podem voltar a importar arquivos ainda presentes na origem.

## Estudo e JLPT

Em vídeos, pressione **T** para abrir a transcrição. Marque a primeira e a última fala do trecho, ouça o intervalo e clique na palavra na frase reunida. O áudio inclui as margens configuradas, com limite total de 90 segundos.

**Progresso → JLPT** cruza os cartões com os níveis disponíveis, de N5 a N1. Escolha uma área e um nível para filtrar a grade, examinar exemplos e priorizar itens de estudo. A cobertura é estimada. A presença de uma palavra em cartão novo ou de uma estrutura nos exemplos não significa domínio. Para kanji, o nível vem da palavra mais básica na lista e o domínio automático requer duas palavras distintas dominadas.

Em **Configurações → Revisão**, escolha duas ou quatro respostas e ajuste retenção, intervalo máximo e reaprendizagem. Em **Revisar**, personalize limites, ordem, irmãos, áudio e frente por baralho.

## Mangás e novels

O Nagi reconhece EPUBs com páginas fixas, sequências de imagens e Open Manga Format. Use **Adicionar obra → Leitura** para abrir uma obra ou **Volumes e OCR** para importar em lote. Mangás já cadastrados como novels com estrutura de quadrinhos reconhecida e sem narração associada voltam à fila de OCR. Abra **Fila e pastas** se precisar retomar uma fila pausada.

Na prévia, escolha o catálogo automático ou **MyAnimeList** via Jikan. Os resultados são filtrados por tipo. O OCR local independe da identificação online.

## Durante uma sessão

| Onde | O que fazer |
| --- | --- |
| Imersão | Abrir vídeo, mangá, novel ou narração, consultar uma palavra e guardar o trecho com mídia |
| Revisar | Escolher um baralho, revelar o verso, escutar palavra e frase e avaliar a resposta |
| Cartões | Filtrar, editar, mover, restaurar cartões da lixeira ou reiniciar o aprendizado |
| Ferramentas | Trabalhar com OCR, áudio, fila e fontes externas também acessíveis na importação e no menu de contexto |
| Progresso | Explorar o JLPT, consultar histórico por obra e tipo de mídia, tempo de escuta, caracteres lidos e revisões |
| Transferir dados | Exportar seus cartões com anexos e histórico ou parear um Android na rede local |
| Configurações → Microsoft Edge | Registrar a conexão local para a extensão consultar seus dicionários e salvar cartões |

Os motores de transcrição, OCR de mangás e alinhamento aparecem em **Configurações → Componentes**. O Nagi baixa e verifica cada pacote ao selecioná-lo. A instalação dos motores de OCR e alinhamento reutiliza o mesmo runtime ONNX.

## Compilar

No Windows, instale Node.js, Rust com a ferramenta MSVC, Visual Studio Build Tools com suporte a C++ e WebView2. A partir da raiz do repositório:

```powershell
npm ci
powershell -NoProfile -File scripts/prepare-rwkv.ps1
npm run tauri -- dev
```

Para gerar o instalador com as ferramentas de mídia da versão publicada, use `scripts/build-public.ps1 -CoreDirectory <pasta-Core>`. A instalação publicada contém essa pasta em `Motores/Core`. O script copia os recursos listados no manifesto, confere os hashes e gera o instalador NSIS. O código dos motores de revisão está em `src-tauri/vendor`. Consulte os [créditos e avisos dos componentes](THIRD_PARTY/componentes.md).

## Verificar

```powershell
npm test
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
```

O [release 0.22.4](https://github.com/DCardoso-Github/Nagi-Desktop/releases/tag/v0.22.4) inclui o instalador e os hashes SHA-256. O executável Windows desta versão é distribuído sem assinatura Authenticode. O pareamento Android exige que os dois dispositivos estejam na mesma rede. A disponibilidade de áudio e imagem de streaming depende das permissões de captura do navegador.
