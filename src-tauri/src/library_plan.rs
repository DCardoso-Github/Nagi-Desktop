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
        Ok(())
    }
}
