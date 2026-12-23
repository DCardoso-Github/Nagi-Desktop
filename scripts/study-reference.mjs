// Offline snapshot for both clients. Updating the revision and the totals is an editorial decision.
// Run node scripts/study-reference.mjs [cacheDirectory] [pathToMobileAndroid].
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
const revision='0d1d3410bec90bd4098a7c72de820543cb4f707c'
const cache=process.argv[2] || '.tools/openjlpt-'+revision
mkdirSync(cache,{recursive:true})
const counts=[[674,81,84],[630,98,169],[1659,101,387],[1778,123,398],[3070,123,1345]]
const data={ revision, credit:'OpenJLPT · Jonathan Waller · JMdict e KANJIDIC2 (EDRDG) · Tatoeba', license:'https://creativecommons.org/licenses/by-sa/4.0/', url:'https://github.com/evanclan/OpenJLPT', words:[], grammar:[], kanji:[] }
const senses={
 subject:'sujeito',time:'tempo',destination:'destino','place of existence':'localização','indirect object':'objeto indireto',frequency:'frequência','place of action':'local da ação',means:'meio',and:'adição',with:'companhia',or:'alternativa',possessive:'posse',from:'origem',until:'limite',question:'pergunta',while:'simultaneidade',reason:'causa',but:'contraste',decide:'decisão',approximately:'aproximação','na-adjective':'adjetivo な',named:'nome',appearance:'aparência',hearsay:'relato','hearsay/conjecture':'relato ou hipótese',potential:'potencial',passive:'passiva',prohibition:'proibição',conditional:'condição',although:'concessão',purpose:'finalidade','embedded question':'pergunta indireta',emphasis:'ênfase',nominalizer:'nominalização',suggestion:'sugestão',make:'transformação',instruction:'instrução','typical of':'característica',like:'semelhança',extent:'grau',even:'inclusão'
}
for(const n of [5,4,3,2,1]){
  function rows(part){
    const path=join(cache,part+'-'+n+'.json')
    if(!existsSync(path))execFileSync('curl',['-fsSL','--retry','3','https://raw.githubusercontent.com/evanclan/OpenJLPT/'+revision+'/data/json/'+part+'/n'+n+'.json','-o',path])
    const list=JSON.parse(readFileSync(path,'utf8'))
    assert(list.every(x=>x.level==='N'+n))
    return list
  }
  const v=rows('vocab'),g=rows('grammar'),k=rows('kanji')
  assert.deepEqual([v.length,g.length,k.length],counts[5-n])
  for(const a of v)data.words.push([a.level,a.word,a.reading||a.word,a.meanings.join(' · ')])
  for(const a of g){
    const term=a.pattern.replace(/^〜/,'').replace(/（([a-z /-]+)）/g,(_,s)=>'（'+(senses[s]||s)+'）')
    const text='[意味]\n'+a.meaning+'\n[接続]\n'+a.formation+(a.notes?'\n[Uso]\n'+a.notes:'')
    data.grammar.push([a.level,term,text,a.examples[0].ja,a.id])
  }
  for(const a of k)data.kanji.push([a.level,a.character,a.grade<=8?a.grade:0,a.strokes,a.onyomi.join('、'),a.kunyomi.join('、'),a.meanings.join(' · ')])
}
assert.equal(new Set(data.kanji.map(a=>a[1])).size,2383)
// A swap between grades would preserve counts. Pin the verified character sets too.
// Sort by UTF-16 code units within each grade, in order 1–6, then secondary.
const joyo=[1,2,3,4,5,6,8].map(n=>data.kanji.filter(a=>a[2]===n).map(a=>a[1]).sort())
assert.deepEqual(joyo.map(row=>row.length),[80,160,200,202,193,191,1110])
assert.equal(createHash('sha256').update(joyo.map(row=>row.join('')).join('|')).digest('hex'),
  '830ade23b37bef287543fade2b28002b32b04455ee087a390c06639aabbd9f04','Recheck the Jōyō table and school grades before replacing this edition.')
const body=JSON.stringify(data)+'\n'
for(const dir of ['src',process.argv[3]].filter(Boolean))writeFileSync(join(dir,'study-reference.txt'),body)
