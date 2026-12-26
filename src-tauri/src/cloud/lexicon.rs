//! Portable, streaming dictionary exchange. Never open a SQLite file from a peer.
//! Import only missing packages and do not transfer preferences or import paths.
use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use std::io::{BufRead, BufReader};
const SIZE: u64 = 32 << 30;
const LINE: u64 = 32 << 20;
fn packages(db: &Connection) -> Result<Value> {
    rows(
        db,
        "SELECT title,revision,entries,coalesce(enabled,1) enabled FROM packages LEFT JOIN preferences USING(title) ORDER BY title",
        [],
    )
}
fn write_line(out: &mut impl Write, value: &Value) -> Result<()> {
    let bytes = serde_json::to_vec(value)?;
    ensure!(
        (bytes.len() as u64) < LINE,
        "Registro de dicionário muito grande."
    );
    out.write_all(&bytes)?;
    out.write_all(b"\n")?;
    Ok(())
}
pub(super) fn send(root: &Path, base: &Path) -> Result<Option<String>> {
    let _guard = components::DICTIONARIES
        .try_lock()
        .map_err(|_| anyhow::anyhow!("Dicionários ocupados."))?;
    let db = dict::db(root)?;
    let tx = db.unchecked_transaction()?;
    let meta = packages(&tx)?;
    if meta.as_array().unwrap().is_empty() {
        return Ok(None);
    }
    let key = hash(&serde_json::to_vec(&meta)?);
    let path = child(&folder(base, "dictionaries")?, &format!("{key}.zst"))?;
    if path.try_exists()? {
        return Ok(Some(key));
    }
    atomic(&path, |file| {
        let mut z = zstd::Encoder::new(file, 2)?;
        z.include_checksum(true)?;
        export_rows(&tx,&mut z,&meta,None)?;
        z.finish()?;
        Ok(())
    })?;
    Ok(Some(key))
}
pub(super) fn portable(root:&Path,title:&str,path:&Path)->Result<()> {
    let db=dict::db(root)?;
    let tx=db.unchecked_transaction()?;
    let meta=rows(&tx,"SELECT title,revision,entries,1 enabled FROM packages WHERE title=?",[title])?;
    ensure!(meta[0]["title"]==title,"Dicionário ausente.");
    atomic(path,|out|{
        let mut z=flate2::write::GzEncoder::new(out,flate2::Compression::fast());
        export_rows(&tx,&mut z,&meta,Some(title))?;
        z.finish()?;
        Ok(())
    })
}
fn export_rows(tx:&Connection,mut z:impl Write,meta:&Value,title:Option<&str>)->Result<()>{
        write_line(&mut z, meta)?;
        let mut count = 0u64;
        for (tag, sql) in [
            (
                "term",
                "SELECT dict,term,reading,definition,refid,score,kind FROM terms",
            ),
            ("meta", "SELECT dict,term,reading,kind,info FROM meta"),
            ("detail", "SELECT dict,refid,details FROM term_details"),
            ("art", "SELECT dict,path,mime,bytes FROM lex_art"),
            (
                "figure",
                "SELECT a.dict,a.path,f.refid,f.caption,f.small FROM lex_figures f JOIN lex_art a ON a.id=f.art",
            ),
        ] {
            let mut q = tx.prepare(&format!("{sql} WHERE dict IN (SELECT title FROM packages WHERE ?1 IS NULL OR title=?1)"))?;
            let len = q.column_count();
            let mut cursor = q.query([title])?;
            while let Some(row) = cursor.next()? {
                let mut line = vec![json!(tag)];
                for i in 0..len {
                    line.push(match row.get_ref(i)? {
                        ValueRef::Text(s) => json!(std::str::from_utf8(s)?),
                        ValueRef::Integer(n) => json!(n),
                        ValueRef::Blob(bytes) => json!(STANDARD.encode(bytes)),
                        ValueRef::Real(n) => json!(n),
                        ValueRef::Null => Value::Null,
                    });
                }
                write_line(&mut z, &Value::Array(line))?;
                count += 1;
            }
        }
        write_line(&mut z, &json!(["end", count]))?;
        Ok(())
}
fn next(reader: &mut impl BufRead, remaining: &mut u64) -> Result<Value> {
    let mut line = Vec::new();
    let n = reader.take(LINE).read_until(b'\n', &mut line)? as u64;
    ensure!(
        n > 0 && line.last() == Some(&b'\n') && n <= *remaining,
        "Dicionário incompleto ou grande demais."
    );
    *remaining -= n;
    Ok(serde_json::from_slice(&line)?)
}
pub(super) fn receive(root: &Path, base: &Path, key: &str, stats: &mut Stats) -> Result<()> {
    ensure!(
        key.len() == 64 && key.bytes().all(|c| c.is_ascii_hexdigit()),
        "Identificação de dicionário inválida."
    );
    let path = child(&folder(base, "dictionaries")?, &format!("{key}.zst"))?;
    if !path.is_file() {
        stats.missing += 1;
        return Ok(());
    }
    let _guard = components::DICTIONARIES
        .try_lock()
        .map_err(|_| anyhow::anyhow!("Dicionários ocupados."))?;
    let mut db = dict::db(root)?;
    let input = BufReader::new(zstd::Decoder::new(fs::File::open(path)?)?);
    import_rows(&mut db,input,Some(key),None,stats)
}
pub(super) fn install(root:&Path,path:&Path,title:&str)->Result<()>{
    let _guard=components::DICTIONARIES.try_lock().map_err(|_|anyhow::anyhow!("Dicionários ocupados."))?;
    let mut db=dict::db(root)?;
    let input=BufReader::new(flate2::read::GzDecoder::new(fs::File::open(path)?));
    import_rows(&mut db,input,None,Some(title),&mut Stats::default())
}
fn import_rows(db:&mut Connection,mut input:impl BufRead,key:Option<&str>,title:Option<&str>,stats:&mut Stats)->Result<()> {
    let mut remaining = SIZE;
    let meta = next(&mut input, &mut remaining)?;
    ensure!(
        if let Some(key)=key {hash(&serde_json::to_vec(&meta)?) == key} else {meta.as_array().is_some_and(|a|a.len()==1)&&meta[0]["title"].as_str()==title},
        "Identidade do pacote divergente."
    );
    let tx = db.transaction()?;
    let mut take = BTreeSet::new();
    for row in meta.as_array().context("Catálogo inválido.")? {
        let title = required(row, "title")?;
        if tx
            .prepare_cached("SELECT 1 FROM packages WHERE title=?1 UNION ALL SELECT 1 FROM removed_packages WHERE title=?1")?
            .exists([title])?
        {
            continue;
        }
        tx.execute(
            "INSERT INTO packages(title,revision,entries,imported) VALUES(?,?,?,?)",
            params![
                title,
                row["revision"].as_str(),
                row["entries"].as_i64(),
                stamp()
            ],
        )?;
        tx.execute("INSERT OR IGNORE INTO preferences VALUES(?,(SELECT COALESCE(max(priority),0)+1 FROM preferences),?)",params![title, row["enabled"]!=0])?;
        take.insert(title);
    }
    if take.is_empty() {
        return Ok(());
    }
    let mut count = 0u64;
    loop {
        let v = next(&mut input, &mut remaining)?;
        if v[0] == "end" {
            ensure!(
                v[1] == count && input.fill_buf()?.is_empty(),
                "Fim de dicionário inválido."
            );
            break;
        }
        count += 1;
        let d = v[1].as_str().context("Dicionário sem nome.")?;
        if !take.contains(d) {
            continue;
        }
        let s = |i: usize| v[i].as_str().unwrap_or("");
        match s(0){
            "term"=>tx.prepare_cached("INSERT INTO terms(dict,term,reading,definition,refid,score,kind) VALUES(?,?,?,?,?,?,?)")?.execute(params![d,s(2),s(3),s(4),s(5),v[6].as_i64(),s(7)])?,
            "meta"=>tx.prepare_cached("INSERT INTO meta(dict,term,reading,kind,info) VALUES(?,?,?,?,?)")?.execute(params![d,s(2),s(3),s(4),s(5)])?,
            "detail"=>tx.prepare_cached("INSERT INTO term_details(dict,refid,details) VALUES(?,?,?)")?.execute(params![d,s(2),s(3)])?,
            "art"=>tx.prepare_cached("INSERT INTO lex_art(dict,path,mime,bytes) VALUES(?,?,?,?)")?.execute(params![d,s(2),s(3),STANDARD.decode(s(4))?])?,
            "figure"=>tx.prepare_cached("INSERT INTO lex_figures(refid,art,caption,small) SELECT ?,id,?,? FROM lex_art WHERE dict=? AND path=?")?.execute(params![s(3),s(4),v[5].as_i64(),d,s(2)])?,
            _=>bail!("Seção do dicionário incompatível.")
        };
    }
    tx.commit()?;
    stats.dictionaries += take.len();
    Ok(())
}
