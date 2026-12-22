# Sincronização e estudo offline

## Dois computadores

1. Faça backup da coleção. No primeiro PC, conecte uma pasta **privada** que o cliente do OneDrive pessoal, corporativo ou escolar, ou o Google Drive para computador, já sincroniza. Marque os arquivos como disponíveis offline. Confira as regras de compartilhamento da instituição.
2. Em **Configurações → Nuvem**, selecione o provedor, escolha a pasta, selecione os grupos opcionais, conecte e clique em **Sincronizar agora**. A Nagi cria `Nagi-Sync`. Ela não pede tokens de acesso. A data exibida indica a gravação local. Confira no aplicativo do provedor se o envio terminou.
3. Aguarde a pasta chegar ao segundo computador. Abra um perfil próprio, conecte o mesmo destino e repita a operação. Evite clonar manualmente um perfil já conectado. Cada instalação precisa de um identificador exclusivo.
4. A sincronização automática é opcional e verifica a cada 15 minutos no Início e na Biblioteca. Antes de mudar de aparelho, faça uma troca manual, aguarde o envio e sincronize no destino. Se duas edições forem simultâneas, escolha a versão do cartão ou do exemplo. Respostas distintas de revisão entram no histórico em ordem de data e identificador.

| Grupo | Conteúdo |
| --- | --- |
| Obrigatório | Cartões ativos, formatação, nome do baralho, etiquetas, estado de suspensão, exemplos, títulos de origem e respostas |
| Pronúncias | Gravação da palavra anexada ao cartão |
| Banco de pronúncias | Banco incorporado android.db, preservando uma instalação local já configurada |
| Mídias | Imagens e áudio das frases nos exemplos |
| Dicionários | Todos os pacotes com termos, metadados e ilustrações. Somente títulos ausentes são importados |

Os arquivos ficam legíveis a quem tem acesso à pasta. Não há uma camada adicional de criptografia da Nagi. A sincronização não transfere a biblioteca integral de obras, as pastas externas do Local Audio, executáveis ou bancos SQLite. Os anexos só preenchem lacunas. Desativar uma categoria ou desconectar preserva os arquivos já copiados. As exclusões são locais. Um perfil novo ainda pode receber uma cópia ativa de outro perfil. Proteja e faça backup da pasta antes de remover cópias antigas.

## Formato e recuperação

- `vault.id` identifica a coleção. A troca de pasta interrompe a operação se este identificador mudar. `devices/<id>.json` contém uma versão por dispositivo, com um limite de 256 MiB de texto. Cada cartão e exemplo guarda sua versão por aparelho. Comparar as versões evita usar a hora do computador para escolher entre duas edições.
- As respostas entram uma vez por identificador. A agenda é recalculada no destino. Cada manifesto é aplicado em transação. Uma falha em um dispositivo posterior não desfaz a importação de um dispositivo anterior.
- Os anexos têm limite individual de 256 MiB. A Nagi verifica seu SHA-256 antes de vinculá-los. Os dicionários são pacotes zstd com verificação de integridade e identificação pelo catálogo de títulos, revisões e contagens.
- Se o provedor estiver com arquivos pendentes, espere a conclusão e sincronize novamente. Não altere manualmente os manifestos. Se o provedor criar cópias conflitantes, mantenha as duas em backup antes de restaurar o arquivo correto.

## Celular e tablet

O aplicativo Android é mantido em [Nagi-Mobile](https://github.com/DCardoso-Github/Nagi-Mobile). A transferência nativa usa o pareamento na mesma rede. Para enviar só os dicionários e o banco de pronúncias no Android 0.24.1 ou posterior, selecione **Sem cartões** e desmarque o histórico e as obras. O pacote pode exigir vários GB de espaço temporário. A sincronização por pasta descrita acima cobre os computadores Windows.

A interface web offline gerada por `npm run build:mobile` é uma alternativa para sessões portáteis. Sirva `release/Nagi-Mobile` por HTTPS ou localhost. Em **Novo cartão**, informe o termo e a definição. A frase é opcional e, quando presente, deve conter o termo. Os cartões ficam no armazenamento local do navegador. Use **Exportar cartões para o computador** antes de limpar o navegador. No desktop, abra **Revisar → Revisar em outro aparelho → Importar cartões do celular**. O pacote aceita até 200 cartões. Arquivos de respostas de sessões HTML emitidas pelo PC têm sua própria opção de importação.

## Validação

Duas bases SQLite isoladas, pasta temporária e dados de demonstração. Cobertura de edição simultânea, respostas em ordem diferente, arquivos truncados, categorias independentes, troca de destino, desconexão e reimportação. A validação de conta real e das políticas de cada instituição permanece pendente.

[Sincronização](../prints/E7-nuvem.png) · [Conflitos](../prints/E7-conflitos.png) · [Celular](../prints/E7-celular.png) · [Tablet](../prints/E7-tablet.png)
