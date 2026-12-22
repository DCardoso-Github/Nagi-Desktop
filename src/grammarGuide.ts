// A short usage note and one productive pattern per local lesson.
// Imported dictionary articles are kept separate so the reader can compare them.
const notes: Record<string, [string, string]> = {
  が好き: [
    'N + が好き',
    'Marque com が aquilo de que a pessoa gosta. Em 私は猫が好きです, 私 é o tópico e 猫 é a preferência.',
  ],
  たい: [
    'V sem ます + たい',
    'Descreve um desejo de quem fala. 行きます vira 行きたい. Para negar, use 行きたくない.',
  ],
  ませんか: [
    'V sem ます + ませんか',
    'Faça um convite deixando espaço para o outro decidir. 一緒に indica que a ação é conjunta.',
  ],
  ている: [
    'V na forma て + いる',
    '歩いている mostra uma ação em curso. 開いている descreve o estado da porta ou janela depois de aberta.',
  ],
  ましょう: [
    'V sem ます + ましょう',
    'Propõe que o grupo faça algo junto. 休みましょう sugere uma pausa e 休みませんか convida o outro a decidir.',
  ],
  ながら: [
    'V sem ます + ながら + ação principal',
    'O mesmo sujeito realiza duas ações ao mesmo tempo. A ação que vem no fim recebe o foco.',
  ],
  かもしれない: [
    'Forma simples + かもしれない',
    'Apresenta uma hipótese com cautela. Com substantivo no presente afirmativo, omita だ, como em 雪かもしれない.',
  ],
  ことがある: [
    'V na forma た + ことがある',
    'Indica uma experiência anterior. Com o verbo na forma de dicionário, a expressão passa a indicar algo que acontece às vezes.',
  ],
  てみる: [
    'V na forma て + みる',
    'Experimente uma ação para descobrir o resultado. 食べてみる equivale a provar para ver como é.',
  ],
  ようになる: [
    'V na forma de dicionário ou potencial + ようになる',
    'Marca uma mudança de hábito ou capacidade. 読めるようになる indica que a pessoa passou a conseguir ler.',
  ],
  わけではない: [
    'Forma simples + わけではない',
    'Limita uma conclusão. Em 嫌いなわけではない, o falante rejeita a ideia de que detesta algo sem afirmar que gosta.',
  ],
  たびに: [
    'V na forma de dicionário ou N + の + たびに',
    'Sempre que a primeira situação ocorre, a segunda se repete. Com substantivo, use a ligação の.',
  ],
  うちに: [
    'V + うちに · N + のうちに',
    'Indica a oportunidade de agir antes de uma mudança. Em 明るいうちに, a referência é o período em que ainda há luz.',
  ],
  おかげで: [
    'N + のおかげで',
    'Atribui um resultado favorável a uma causa. O tom também pode ser irônico quando o resultado é ruim.',
  ],
  に違いない: [
    'V na forma simples ou N + に違いない',
    'Expressa uma conclusão em que o falante confia muito, geralmente com base em indícios.',
  ],
  にもかかわらず: [
    'N + にもかかわらず',
    'Introduz um fato que contrariaria a expectativa criada pela primeira parte. É frequente em texto formal.',
  ],
  に限らず: [
    'N + に限らず',
    'Amplia o alcance de uma afirmação além do primeiro caso mencionado. Procure na sequência os outros casos incluídos.',
  ],
  ものの: [
    'V na forma simples + ものの',
    'Admite um fato e em seguida apresenta uma ressalva ou um desfecho inesperado.',
  ],
  に応じて: [
    'N + に応じて',
    'O resultado se ajusta à condição anterior. Antes de outro substantivo, use に応じた.',
  ],
  にすぎない: [
    'N + にすぎない',
    'Reduz o peso atribuído a algo. 一例にすぎない indica que se trata apenas de um exemplo.',
  ],
  あっての: [
    'N₁ + あっての + N₂',
    'O primeiro elemento é indispensável para que o segundo exista. Em 健康あっての幸せ, a saúde sustenta a felicidade.',
  ],
  を余儀なくされた: [
    'N de ação + を余儀なくされた',
    'Uma circunstância externa obrigou alguém a agir. O substantivo antes de を indica a ação inevitável.',
  ],
  に至るまで: [
    'N + に至るまで',
    'Destaca o limite de uma série. 細部に至るまで inclui até os menores detalhes.',
  ],
  ならでは: [
    'N₁ + ならではの + N₂',
    'Destaca uma qualidade singular que o primeiro elemento torna possível. É comum ao valorizar a identidade de um lugar.',
  ],
  をよそに: [
    'N + をよそに',
    'A ação segue adiante sem levar em conta uma preocupação, expectativa ou reação que aparece antes de を.',
  ],
  かたわら: [
    'V na forma de dicionário + かたわら · N + のかたわら',
    'Apresenta uma segunda atividade mantida em paralelo com uma ocupação principal. As duas podem ocorrer em horários diferentes. Compare com ながら, que também pode ligar ações simultâneas de curta duração.',
  ],
}
export const studyNote = (term: string) => {
  const key = term.replace(/[〜～~…\s]/gu, '')
  return Object.hasOwn(notes, key) ? notes[key] : undefined
}

const labels = new Map([
  ['意味', 'Sentido'],
  ['意味・用法', 'Sentido e uso'],
  ['意味・使い方', 'Sentido e uso'],
  ['用法', 'Uso'],
  ['使い方', 'Uso'],
  ['接続', 'Formação'],
  ['形', 'Formação'],
  ['文型', 'Construção'],
  ['英訳', 'Em inglês'],
  ['説明', 'Explicação'],
  ['例文', 'Exemplos'],
  ['例', 'Exemplos'],
  ['注意', 'Atenção'],
  ['備考', 'Observações'],
  ['補足', 'Observações'],
  ['ポイント', 'Ponto-chave'],
  ['類似文型', 'Construções semelhantes'],
  ['類似表現', 'Expressões semelhantes'],
  ['比較', 'Comparação'],
  ['Meaning', 'Sentido'],
  ['Structure', 'Formação'],
  ['Examples', 'Exemplos'],
])

export function grammarSections(article: string) {
  const sections: { title: string; lines: string[] }[] = []
  let title = 'Sentido'
  let skippingLevel = false
  for (let line of article.split(/\r?\n/)) {
    line = line.trim()
    if (!line || /^(?:【\s*){1,2}JLPT\s*N\s*[1-5]\s*】\s*文法.*?】$/iu.test(line.normalize('NFKC')))
      continue
    const match = line.match(
      /^(?:\[([^\]]{1,32})\]|［([^］]{1,32})］|【([^】]{1,32})】)\s*[:：]?\s*(.*)$/u,
    )
    if (labels.has(line)) {
      title = labels.get(line)!
      skippingLevel = false
      continue
    }
    if (match) {
      const key = (match[1] || match[2] || match[3]).trim()
      skippingLevel = /^JLPT\s*レベル$/iu.test(key)
      if (!skippingLevel) title = labels.get(key) || key
      line = match[4]
    }
    if (!line) continue
    if (skippingLevel) {
      skippingLevel = false
      if (/^N\s*[1-5]$/iu.test(line.normalize('NFKC'))) continue
    }
    let last = sections.at(-1)
    if (last?.title !== title) {
      last = { title, lines: [] }
      sections.push(last)
    }
    last.lines.push(line)
  }
  return sections
}
