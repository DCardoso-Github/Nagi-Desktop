//! Read-only file checks and persistent editorial decisions.
//! File names and catalog suggestions must never override reviewed numbering.
use super::*;

pub(super) fn inspect_file(c: &Connection, raw: &str) -> Result<Value> {
    let path = Path::new(raw);
    let format = kind(path).context("Formato não reconhecido")?;
    let file = media::verify_file(raw, &[ext(path).as_str()])?;
    let before = signature(&file)?;
    let digest = fingerprint(&file)?;
    let detected = if format == "Novel" && comic_epub(&file) { "Mangá" } else { format };
    let prior = existing(c, raw)?;
    if let Some(ref key) = prior {
        let hash: String = c.query_row("SELECT digest FROM files WHERE work=?", [key], |r| r.get(0))?;
        ensure!(hash.is_empty() || hash == digest, "A origem foi substituída. Confira o vínculo anterior.");
    }
    let found = match prior {
        Some(key) => Some(key),
        None => c.query_row("SELECT work FROM files WHERE digest=? ORDER BY work LIMIT 1",
            [&digest], |r| r.get::<_,String>(0)).optional()?,
    };
    let mut duplicate = "";
    let mut work = None::<String>;
    if let Some(key) = found {
        let trash = c.prepare("SELECT 1 FROM settings WHERE key='trash:'||?")?.exists([&key])?;
        duplicate = if trash { "trash" } else { "library" };
        work = Some(key);
    }
    ensure!(before == signature(&file)?, "O arquivo mudou durante a conferência.");
    Ok(json!({"kind":detected, "digest":digest, "bytes":file.metadata()?.len(),
        "duplicate":duplicate, "work":work}))
}

fn validate(plan: &Value, format: &str) -> Result<()> {
    let title = required(plan, "title")?.trim();
    ensure!(title.chars().count() <= 280 && !title.chars().any(char::is_control), "Confira o título da obra.");
    let axis = required(plan, "axis")?;
    let valid = match format {
        "Mangá" | "Novel" => matches!(axis, "volume" | "chapter"),
        "Escuta" => axis == "chapter",
        "Vídeo" | "Anime" | "Série" | "Filme" => axis == "episode",
        _ => false,
    };
    ensure!(valid, "Tipo de parte incompatível.");
    for key in ["number","season"] {
        if !plan[key].is_null() {
            let n = plan[key].as_u64().context("Numeração inválida")?;
            ensure!(n <= 9999 && (key != "season" || (axis == "episode" && n > 0)), "Numeração inválida.");
        }
    }
    Ok(())
}

pub(super) fn validate_import(p: &Value, path: &Path, hash: &str) -> Result<()> {
    let format = required(p, "kind")?;
    ensure!(p["skipExisting"] == true && required(p,"digest")? == hash,
        "O arquivo mudou após a conferência. Analise novamente.");
    ensure!(kind(path) == Some(format) || (ext(path) == "epub" && format == "Mangá"),
        "Formato incompatível com o arquivo.");
    ensure!(Uuid::parse_str(required(p, "batch")?).is_ok(), "Lote inválido.");
    validate(&p["plan"], format)
}

pub(super) fn remember(c: &Connection, key: &str, p: &Value) -> Result<()> {
    let plan = &p["plan"];
    c.execute("INSERT INTO library_decisions(work,plan,batch,external) VALUES(?,?,?,?)",
        params![key,plan.to_string(),required(p,"batch")?,p["external"] == true])?;
    c.execute("UPDATE parts SET number=? WHERE work=?",params![plan["number"].as_i64(),key])?;
    Ok(())
}

// Reconnect only to an exact content match. An old file reappearing at the
// original path is safe as well, but never displace an existing other file.
pub(super) fn reconnect(c: &mut Connection, p: &Value) -> Result<Value> {
    let key = required(p, "work")?;
    let raw = required(p, "path")?;
    let path = Path::new(raw);
    ensure!(kind(path).is_some(), "Formato não reconhecido.");
    media::verify_file(raw, &[ext(path).as_str()])?;
    let sig = signature(path)?;
    let hash = fingerprint(path)?;
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let (current, digest): (String,String) = tx.query_row(
        "SELECT w.path,f.digest FROM works w JOIN files f ON w.id=f.work WHERE w.id=?
        AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id)",[key],
        |r| Ok((r.get(0)?,r.get(1)?))).context("Obra indisponível.")?;
    ensure!(current==required(p,"previous")? && (!Path::new(&current).is_file() || current==raw),
        "O arquivo voltou a ficar disponível. Atualize a biblioteca.");
    ensure!(ext(Path::new(&current))==ext(path) && hash==digest,
        "Este arquivo não corresponde ao original. Selecione a mesma parte.");
    ensure!(existing(&tx,raw)?.is_none_or(|id|id==key), "Arquivo ligado a outra obra.");
    if current==raw {
        ensure!(signature(path)?==sig, "Arquivo alterado.");
        tx.execute("UPDATE files SET online=1,signature=? WHERE work=?",params![sig,key])?;
        refresh(&tx,key)?;
    } else {
        ensure!(!managed::local(&tx,path)?, "Escolha o arquivo de origem fora da biblioteca.");
        relocate(&tx,key,raw,&sig)?;
    }
    tx.commit()?;
    Ok(json!(true))
}

// One local checkpoint per confirmed batch. Reconcile it with committed works
// on resume, including a crash between adding a work and updating the UI.
pub(super) fn draft(c: &Connection, p: &Value) -> Result<Value> {
    let op = text(p, "op");
    if op == "listImports" {
        let list = rows(c, "SELECT batch,saved,json_array_length(payload,'$.rows') total,
            json_extract(payload,'$.rows[0].plan.title') title
            FROM import_drafts ORDER BY saved DESC", [])?;
        let folder = Path::new(c.path().context("Perfil sem arquivo")?)
            .parent().context("Perfil não encontrado")?.join("Biblioteca");
        return Ok(json!({"list":list,"root":folder}));
    }
    let batch = required(p, "batch")?;
    ensure!(Uuid::parse_str(batch).is_ok(), "Lote inválido.");
    match op {
        "saveImport" => {
            let entries = p["rows"].as_array().context("Lote inválido.")?;
            ensure!(!entries.is_empty(), "Lote vazio.");
            let mut digests = BTreeSet::new();
            for row in entries {
                required(row, "path")?;
                validate(&row["plan"], required(row, "kind")?)?;
                ensure!(digests.insert(required(&row["inspection"], "digest")?), "Há arquivos repetidos.");
            }
            let payload = json!({"external":p["external"] == true,"rows":entries});
            c.execute("INSERT INTO import_drafts(batch,payload,saved) VALUES(?,?,?)
                ON CONFLICT(batch) DO UPDATE SET payload=excluded.payload,saved=excluded.saved",
                params![batch,payload.to_string(),stamp()])?;
        }
        "resumeImport" => {
            let raw: String = c.query_row("SELECT payload FROM import_drafts WHERE batch=?",
                [batch], |r| r.get(0)).context("O lote já foi concluído ou descartado.")?;
            let mut payload: Value = serde_json::from_str(&raw)?;
            payload["confirmed"] = rows(c, "SELECT f.digest,d.work,
                EXISTS(SELECT 1 FROM settings WHERE key='trash:'||d.work) trashed
                FROM library_decisions d JOIN files f ON f.work=d.work WHERE d.batch=?", [batch])?;
            return Ok(payload);
        }
        "dismissImport" => {
            c.execute("DELETE FROM import_drafts WHERE batch=?", [batch])?;
        }
        _ => bail!("Ação de lote inválida."),
    }
    Ok(Value::Null)
}

// Validate the whole selection before applying a swap. The optimistic check
// prevents a second window from silently overwriting a newer edit.
pub(super) fn organize(c: &mut Connection, p: &Value) -> Result<Value> {
    let items = p["items"].as_array().context("Selecione as partes")?;
    ensure!(!items.is_empty(), "Selecione as partes.");
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut seen = BTreeSet::new();
    let mut keys = BTreeSet::new();
    for item in items {
        let key = required(item,"work")?;
        ensure!(keys.insert(key), "Item repetido.");
        let (format, old, number): (String, Option<String>, Option<i64>) = tx.query_row(
            "SELECT w.kind,d.plan,p.number FROM works w JOIN parts p ON p.work=w.id
             LEFT JOIN library_decisions d ON d.work=w.id WHERE w.id=?
             AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id)", [key],
             |r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).context("Item indisponível. Atualize a coleção.")?;
        ensure!(old.as_deref()==item["previous"].as_str() && number==item["previousNumber"].as_i64(),
            "A organização mudou em outra janela. Reabra a obra.");
        let plan = &item["plan"];
        validate(plan, &format)?;
        if let Some(n) = plan["number"].as_i64() {
            ensure!(seen.insert((format, text(plan,"axis"), plan["season"].as_i64().unwrap_or(1), n)),
                "Há números repetidos na mesma edição.");
        }
    }
    for item in items {
        let key = required(item,"work")?;
        let plan = &item["plan"];
        tx.execute("INSERT INTO library_decisions(work,plan) VALUES(?,?)
            ON CONFLICT(work) DO UPDATE SET plan=excluded.plan",params![key,plan.to_string()])?;
        tx.execute("UPDATE parts SET number=? WHERE work=?",params![plan["number"].as_i64(),key])?;
    }
    tx.commit()?;
    Ok(json!(items.len()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reviewed_imports_are_bound_to_content_and_swaps_are_atomic() -> Result<()> {
        let root = std::env::temp_dir().join(id());
        fs::create_dir_all(&root)?;
        let mut db = data::open(&root.join("profile"))?;
        let batch = id();
        let mut changes = Vec::new();
        let mut snapshot = Vec::new();
        for n in [2, 1] {
            let src = root.join(format!("メダリスト 第{n}巻.cbz"));
            fs::write(&src, format!("volume {n}"))?;
            let check = inspect_file(&db, src.to_str().unwrap())?;
            assert_eq!(check["duplicate"], "");
            let mut args = json!({"path":src,"kind":"Mangá","title":format!("メダリスト 第{n}巻"),
                "skipExisting":true,"batch":batch,"external":n==1,"digest":"stale",
                "plan":{"title":"メダリスト","axis":"volume","number":n}});
            assert!(data::add_work(&mut db, &args).is_err());
            args["digest"] = check["digest"].clone();
            snapshot.push(json!({"path":src, "kind":"Mangá", "inspection":check,"plan":args["plan"]}));
            draft(&db,&json!({"op":"saveImport","batch":batch,"rows":snapshot}))?;
            let key = data::add_work(&mut db, &args)?;
            let work = key.as_str().unwrap();
            let saved = data::work(&db, work)?.0;
            assert_eq!(Path::new(&saved) == src, n==1);
            assert_eq!(fs::read(&saved)?,fs::read(&src)?);
            assert_eq!(inspect_file(&db, src.to_str().unwrap())?["duplicate"],"library");
            assert!(data::add_work(&mut db,&args)?.is_null());
            changes.push(json!({"work":work,"previous":args["plan"].to_string(),"previousNumber":n,
                "plan":{"title":"メダリスト","axis":"volume","number":3-n}}));
        }
        drop(db);
        let mut db = data::open(&root.join("profile"))?;
        assert_eq!(draft(&db,&json!({"op":"listImports"}))?["list"][0]["total"],2);
        let resume = json!({"op":"resumeImport","batch":batch});
        let saved = draft(&db, &resume)?;
        assert_eq!(saved["confirmed"].as_array().unwrap().len(),2);
        assert_eq!(saved["rows"][0]["plan"]["number"],2);
        let original = root.join("メダリスト 第1巻.cbz");
        let replacement = root.join("nova origem.cbz");
        fs::rename(&original,&replacement)?;
        let item = changes[1]["work"].as_str().unwrap();
        let mut relink = json!({"work":item,"previous":original,"path":root.join("メダリスト 第2巻.cbz")});
        assert!(reconnect(&mut db,&relink).is_err());
        relink["path"] = json!(replacement);
        reconnect(&mut db,&relink)?;
        assert_eq!(Path::new(&data::work(&db,item)?.0),replacement);
        let mut duplicate = changes.clone();
        duplicate[1]["plan"]["number"] = json!(1);
        assert!(organize(&mut db,&json!({"items":duplicate})).is_err());
        let args = json!({"items":changes});
        organize(&mut db,&args)?;
        assert!(organize(&mut db,&args).is_err());
        let nums = rows(&db, "SELECT p.number FROM parts p JOIN library_decisions d ON p.work=d.work
            WHERE d.batch=? ORDER BY d.external DESC", [&batch])?;
        assert_eq!(nums, json!([{"number":2},{"number":1}]));
        data::trash(&mut db,&json!({"ids":[changes[0]["work"]],"restore":false}))?;
        let first = root.join("メダリスト 第2巻.cbz");
        assert_eq!(inspect_file(&db,first.to_str().unwrap())?["duplicate"],"trash");
        let saved = draft(&db, &resume)?;
        assert!(saved["confirmed"].as_array().unwrap().iter().any(|r|
            r["work"]==changes[0]["work"] && r["trashed"]==1));
        draft(&db,&json!({"op":"dismissImport","batch":batch}))?;
        assert!(draft(&db,&resume).is_err());
        assert!(data::work(&db,changes[1]["work"].as_str().unwrap()).is_ok());
        Ok(())
    }
}
