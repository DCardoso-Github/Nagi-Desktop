//! Only the explicit mobile-card import can create a card. Normal session
//! responses remain restricted to existing desktop-issued sessions.
use super::*;
use std::collections::BTreeSet;

fn field<'a>(v: &'a Value, k: &str, limit: usize) -> Result<&'a str> {
    let val = required(v, k)?.trim();
    ensure!(
        !val.is_empty() && val.chars().count() <= limit && !val.contains('\0'),
        "Confira o campo {k} do cartão."
    );
    Ok(val)
}

pub(super) fn receive(c: &mut Connection, v: &Value) -> Result<Value> {
    let cards = v["cards"]
        .as_array()
        .context("Escolha o arquivo de cartões criado no celular.")?;
    let votes = v["votes"].as_array().context("Faltam as respostas.")?;
    ensure!(
        v["version"] == 1
            && v["kind"] == "nagi-mobile-cards"
            && (1..=200).contains(&cards.len())
            && votes.len() <= cards.len(),
        "Pacote de cartões do celular inválido."
    );
    let batch = format!("mobile:{}", uuid::Uuid::parse_str(required(v, "id")?)?);
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let mut issued = BTreeSet::new();
    let mut created = 0;
    tx.execute("INSERT OR IGNORE INTO works(id,title,kind,changed,status) VALUES('nagi:mobile','Nagi Mobile','Estudo',?,'Planejada')",[stamp()])?;
    for card in cards {
        let id = required(card, "id")?;
        let guid =
            uuid::Uuid::parse_str(id.strip_prefix("mobile:").context("Cartão desconhecido.")?)?;
        ensure!(
            id == format!("mobile:{guid}") && issued.insert(id),
            "Identificador inválido ou repetido."
        );
        let term = field(card, "term", 120)?;
        let definition = field(card, "definition", 2400)?;
        let reading = text(card, "reading").trim();
        let sentence = field(card, "sentence", 1000)?;
        let at = card["created"]
            .as_i64()
            .filter(|n| (1..=stamp() + 300000).contains(n))
            .context("Confira a data de criação.")?;
        let start = sentence
            .find(term)
            .context("O termo precisa aparecer na frase.")?;
        ensure!(
            reading.chars().count() <= 120 && !reading.contains('\0'),
            "Leitura inválida."
        );
        if tx
            .prepare_cached("SELECT 1 FROM offline_pack WHERE id=? AND card=?")?
            .exists(params![batch, id])?
        {
            continue;
        }
        // A card already received via the cloud is also safe to recognize.
        let count=tx.prepare_cached("INSERT INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,kind)
         VALUES(?1,?1,?2,?3,?4,'Nagi Mobile',?5,'',0,'Nagi Mobile','term') ON CONFLICT(id) DO NOTHING")?.execute(params![id,term,reading,definition,at])?;
        if count == 1 {
            tx.prepare_cached("INSERT INTO examples(id,card,work,sentence,target,offset16,pos,image,voice,synth,created)
               VALUES(?1,?1,'nagi:mobile',?2,?3,?4,0,'','',0,?5)")?.execute(params![id,sentence,term,sentence[..start].encode_utf16().count() as i64,at])?;
            created += 1;
        } else {
            ensure!(tx.prepare_cached("SELECT 1 FROM examples e JOIN cards c ON c.id=e.card WHERE c.id=?1 AND e.id=?1 AND c.sense=?1 AND c.created=?2 AND c.id NOT IN (SELECT card FROM card_trash)")?.exists(params![id,at])?, "Já existe outra versão deste cartão. Confira a coleção.");
        }
        tx.prepare_cached("INSERT INTO offline_pack VALUES (?,?,?)")?
            .execute(params![batch, id, at])?;
    }
    for vote in votes {
        let id = required(vote, "card")?;
        ensure!(
            issued.remove(id) && vote["example"] == id,
            "Resposta fora do pacote ou repetida."
        );
    }
    let mut result = consume_votes(&tx, &batch, votes)?;
    result["created"] = json!(created);
    tx.commit()?;
    Ok(result)
}

#[test]
fn mobile_creation_is_atomic_and_idempotent() -> Result<()> {
    let root = std::env::temp_dir()
        .join("nagi-offline")
        .join(uuid::Uuid::new_v4().to_string());
    let mut db = data::open(&root)?;
    let id = format!("mobile:{}", uuid::Uuid::new_v4());
    let mut pack = json!({"kind":"nagi-mobile-cards","version":1,"id":uuid::Uuid::new_v4().to_string(),
        "cards":[{"id":id,"term":"桜","reading":"さくら","definition":"cerejeira","sentence":"🌸 桜が咲く。","created":1000}],
        "votes":[{"card":id,"example":id,"grade":5,"stamp":2000,"duration":1500}]});
    assert!(receive(&mut db, &pack).is_err());
    assert_eq!(
        db.query_row("SELECT COUNT(*) FROM cards", [], |r| r.get::<_, i64>(0))?,
        0
    );
    pack["votes"][0]["grade"] = json!(4);
    assert_eq!(receive(&mut db, &pack)?["created"], 1);
    assert_eq!(
        db.query_row("SELECT offset16 FROM examples", [], |r| r.get::<_, i64>(0))?,
        3
    );
    assert_eq!(receive(&mut db, &pack)?["repeated"], 1);
    assert_eq!(
        db.query_row("SELECT COUNT(*) FROM reviews", [], |r| r.get::<_, i64>(0))?,
        1
    );
    Ok(())
}
