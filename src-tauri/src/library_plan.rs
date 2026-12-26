//! Read-only file checks and persistent editorial decisions.
//! File names and catalog suggestions must never override reviewed numbering.
use super::*;

pub(super) fn inspect_file(c: &Connection, raw: &str) -> Result<Value> {
    let path = Path::new(raw);
    let format = kind(path).context("Formato não reconhecido")?;
    let file = media::verify_file(raw, &[ext(path).as_str()])?;
    let before = signature(&file)?;
    let digest = fingerprint(&file)?;
    let evidence = if ext(&file) == "epub" { comic_format::evidence(&file)? } else { Value::Null };
    let detected = if evidence["comic"] == true { "Mangá" } else { format };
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
    let subtitle = if matches!(detected, "Vídeo" | "Escuta") { companion(path, detected) } else { None };
    let choices=if matches!(detected,"Vídeo"|"Escuta"){subtitle_options(path)}else{Value::Null};
    Ok(json!({"choices":choices,"subtitle":subtitle, "kind":detected, "digest":digest, "bytes":file.metadata()?.len(),
        "duplicate":duplicate, "work":work, "evidence":evidence}))
}

fn validate(plan: &Value, format: &str) -> Result<()> {
    let title = required(plan, "title")?.trim();
    ensure!(!title.is_empty() && title.chars().count() <= 280 && !title.chars().any(char::is_control), "Confira o título da obra.");
    let edition = text(plan, "edition");
    ensure!(edition.chars().count() <= 80 && !edition.chars().any(char::is_control), "Confira o nome da edição.");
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
    if ext(path) == "epub" && p["readerChosen"] != true && p["checkpoint"].is_number() {
        let evidence = comic_format::evidence(path)?;
        ensure!(evidence["uncertain"] != true, "Escolha o leitor para este EPUB.");
    }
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

// A checkpoint includes editable, uninspected items. Only committed work records
// determine ownership, even when a process exits before returning the work ID.
pub(super) fn committed(c: &Connection, batch: &str) -> Result<Value> {
    ensure!(Uuid::parse_str(batch).is_ok(), "Lote inválido.");
    rows(c, "SELECT f.digest,d.work,w.kind,w.title,w.path,d.plan,d.external,
        EXISTS(SELECT 1 FROM settings WHERE key='trash:'||d.work) trashed
        FROM library_decisions d JOIN files f ON f.work=d.work JOIN works w ON w.id=d.work
        WHERE d.batch=? ORDER BY d.rowid", [batch])
}

pub(super) fn change_batch(c: &mut Connection, p:&Value) -> Result<Value> {
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let restore = text(p,"op") == "restoreImport";
    let ids = if restore {
        let key = required(p,"work")?;
        ensure!(tx.prepare("SELECT 1 FROM files JOIN settings ON key='trash:'||work
            WHERE work=? AND digest=?")?.exists(params![key,required(p,"digest")?])?,
            "A obra não está mais na Lixeira ou seu conteúdo mudou.");
        vec![json!(key)]
    } else {
        let saved = committed(&tx,required(p,"batch")?)?;
        let active: BTreeSet<_> = saved.as_array().unwrap().iter().filter(|r|r["trashed"]==0)
            .map(|r|text(r,"work")).collect();
        let preview = p["ids"].as_array().context("Confira os itens do lote.")?;
        ensure!(!active.is_empty() && active.len()==preview.len() &&
            preview.iter().filter_map(Value::as_str).collect::<BTreeSet<_>>() == active,
            "Os itens do lote mudaram. Confira a lista novamente.");
        active.into_iter().map(|id|json!(id)).collect()
    };
    data::change_trash(&tx,&ids,restore)?;
    tx.commit()?;
    Ok(json!(ids.len()))
}

pub(super) fn check_checkpoint(tx: &Connection, p:&Value) -> Result<()> {
    let matched = tx.prepare("SELECT 1 FROM import_drafts d, json_each(d.payload,'$.rows') r
        WHERE d.batch=? AND d.saved=? AND json_extract(d.payload,'$.external')=?
        AND json_extract(r.value,'$.path')=? AND json_extract(r.value,'$.inspection.digest')=?
        AND json_extract(r.value,'$.kind')=? AND json_extract(r.value,'$.checked')=1
        AND json_extract(r.value,'$.plan')=?
        AND coalesce(json_extract(r.value,'$.reconfirm'),0)=0
        AND nullif(json_extract(r.value,'$.error'),'') IS NULL
        AND coalesce(json_extract(r.value,'$.plan.readerChosen'),0)=?")?
        .exists(params![required(p,"batch")?,p["checkpoint"].as_i64(),p["external"]==true,
            required(p,"path")?,required(p,"digest")?,required(p,"kind")?,p["plan"].to_string(),p["readerChosen"]==true])?;
    ensure!(matched, "O rascunho mudou. Retome o lote para conferir.");
    Ok(())
}

pub(super) fn draft(c: &Connection, p: &Value) -> Result<Value> {
    let op = text(p, "op");
    if op == "listImports" {
        let list = rows(c, "SELECT batch,saved,json_array_length(payload,'$.rows') total,
            json_extract(payload,'$.rows[0].plan.title') title
            FROM import_drafts ORDER BY saved DESC", [])?;
        let recent = rows(c, "SELECT d.batch, count(*) total, min(w.title) title
            FROM library_decisions d JOIN works w ON w.id=d.work JOIN files f ON f.work=d.work
            WHERE d.batch IS NOT NULL AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||d.work)
            AND NOT EXISTS(SELECT 1 FROM import_drafts i WHERE i.batch=d.batch)
            GROUP BY d.batch ORDER BY max(d.rowid) DESC LIMIT 5", [])?;
        let folder = Path::new(c.path().context("Perfil sem arquivo")?)
            .parent().context("Perfil não encontrado")?.join("Biblioteca");
        return Ok(json!({"list":list,"recent":recent,"root":folder}));
    }
    let batch = required(p, "batch")?;
    ensure!(Uuid::parse_str(batch).is_ok(), "Lote inválido.");
    match op {
        "saveImport" => {
            let entries = p["rows"].as_array().context("Lote inválido.")?;
            ensure!(!entries.is_empty(), "Lote vazio.");
            let mut paths = BTreeSet::new();
            for row in entries {
                ensure!(paths.insert(required(row,"path")?), "Origem repetida.");
                required(row,"kind")?;
                ensure!(row["plan"]["title"].is_string(), "Rascunho sem título editável.");
            }
            let payload = json!({"external":p["external"] == true,"rows":entries});
            let previous = p["previous"].as_i64();
            let version:Option<i64> = c.query_row("INSERT INTO import_drafts(batch,payload,saved)
                SELECT ?1,?2,?3 WHERE coalesce(?4,0)=0 OR EXISTS(SELECT 1 FROM import_drafts WHERE batch=?1)
                ON CONFLICT(batch) DO UPDATE SET payload=excluded.payload,saved=max(saved+1,excluded.saved)
                WHERE ?4 IS NULL OR saved=?4 RETURNING saved", params![batch,payload.to_string(),stamp(),previous],|r|r.get(0)).optional()?;
            ensure!(version.is_some(), "O rascunho mudou em outra janela. Reabra o lote.");
            return Ok(json!(version));
        }
        "resumeImport" => {
            let (raw, version): (String,i64) = c.query_row("SELECT payload,saved FROM import_drafts WHERE batch=?",
                [batch], |r| Ok((r.get(0)?,r.get(1)?))).context("O lote já foi concluído ou descartado.")?;
            let mut payload: Value = serde_json::from_str(&raw)?;
            payload["confirmed"] = committed(c,batch)?;
            payload["saved"] = json!(version);
            return Ok(payload);
        }
        "dismissImport" => {
            let count=c.execute("DELETE FROM import_drafts WHERE batch=?1 AND (?2 IS NULL OR saved=?2)",
                params![batch,p["previous"].as_i64()])?;
            ensure!(count==1 || p["previous"].is_null(), "O rascunho mudou. Confira a lista novamente.");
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
            ensure!(seen.insert((format, text(plan,"edition").trim().to_lowercase(), text(plan,"axis"), plan["season"].as_i64().unwrap_or(1), n)),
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

#[cfg(test)]
#[path="import_recovery_tests.rs"]
mod recovery_tests;
