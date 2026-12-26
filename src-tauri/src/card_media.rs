//! Attachments belong to cards. Never derive a path from unsanitized deck names.
//! Publish new links before committing SQLite and remove obsolete ones only afterwards.
use super::*;
use rusqlite::{Transaction, TransactionBehavior};
use sha2::{Digest,Sha256};
use std::{collections::{HashMap,HashSet},fs,io};

const CARDS:&str="Cartões";
const DETACHED:&str="Sem vínculo";
const REFERENCES:&str="SELECT word_audio FROM cards UNION ALL SELECT voice FROM examples
    UNION ALL SELECT original FROM voice_variants UNION ALL SELECT enhanced FROM voice_variants
    UNION ALL SELECT image FROM examples UNION ALL SELECT path FROM anki_media
    UNION ALL SELECT path FROM works UNION ALL SELECT subtitle FROM works
    UNION ALL SELECT cover FROM works UNION ALL SELECT cover FROM identifications
    UNION ALL SELECT source FROM media_origins UNION ALL SELECT path FROM narration
    UNION ALL SELECT file FROM example_source";

pub(crate) fn normal(p:&Path)->Result<fs::Metadata>{
    let m=p.symlink_metadata()?;
    ensure!(!m.file_type().is_symlink(),"Link não permitido na pasta de mídia");
    #[cfg(windows)] {
        use std::os::windows::fs::MetadataExt;
        ensure!(m.file_attributes() & 0x400 == 0,"Pasta de mídia redirecionada");
    }
    Ok(m)
}

// Backups and exports accept nested media, but never follow links outside of the profile.
pub fn relative<'a>(root:&Path,file:&'a Path)->Result<&'a Path>{
    let mut dir=root.join("media");
    normal(&dir)?;
    let rel=file.strip_prefix(&dir).context("Mídia fora do perfil")?;
    for part in rel.components() {
        let std::path::Component::Normal(name)=part else {bail!("Caminho de mídia inválido")};
        dir.push(name);
        normal(&dir)?;
    }
    ensure!(dir.is_file(),"Anexo inválido");
    Ok(rel)
}

fn sub(parent:&Path,name:&str)->Result<PathBuf>{
    let path=parent.join(name);
    if !path.try_exists()? {fs::create_dir(&path)?;}
    ensure!(normal(&path)?.is_dir(),"Pasta de mídia inválida");
    Ok(path)
}

fn short(raw:&str)->String {format!("{:x}",Sha256::digest(raw.as_bytes()))[..10].to_owned()}
fn label(raw:&str,limit:usize)->String {
    let value=raw.chars().map(|ch|match ch {
        '/'|'\\'|':'|'|'|'?'|'*'|'<'|'>'|'"'=>' ',
        c if c.is_control()=>' ',
        c=>c,
    }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ");
    let mut value=value.trim_matches(['.',' ']).to_string();
    if value.is_empty(){value="Sem nome".to_owned();}
    let token=value.split('.').next().unwrap_or("").trim().to_ascii_uppercase();
    if matches!(token.as_str(),"CON"|"NUL"|"PRN"|"AUX"|"CONIN$"|"CONOUT$") ||
        ((token.starts_with("LPT")||token.starts_with("COM")) && token.chars().count()==4) {
        value.insert(0,'_');
    }
    if value.encode_utf16().count()>limit {
        let mut len=0;
        let head:String=value.chars().take_while(|ch|{len+=ch.len_utf16();len+11<=limit}).collect();
        return format!("{head}…{}",short(raw));
    }
    value
}

fn folder(media:&Path,deck:&str)->Result<PathBuf>{
    let mut dir=sub(media,CARDS)?;
    let levels=deck.split("::").map(|s|label(s,35)).collect::<Vec<_>>();
    let len=|p:&Path| p.as_os_str().to_string_lossy().encode_utf16().count();
    let budget=242usize.saturating_sub(len(&dir));
    ensure!(budget>=78,"O caminho do perfil está muito longo para cartões.");
    let deck_len=levels.iter().map(|s|s.encode_utf16().count()+1).sum::<usize>();
    if deck_len+70>budget {
        dir=sub(&dir,&label(&levels.join(" · "),(budget-68).max(15)))?;
    } else {
        for level in levels {dir=sub(&dir,&level)?;}
    }
    Ok(dir)
}

fn fingerprint(path:&Path)->Result<Vec<u8>>{
    let mut h=Sha256::new();
    io::copy(&mut fs::File::open(path)?,&mut h)?;
    Ok(h.finalize().to_vec())
}

fn key(path:&Path)->String {path.to_string_lossy().to_lowercase()}
fn references(c:&Connection)->Result<HashSet<String>>{
    let mut paths=HashSet::new();
    let mut stmt=c.prepare(REFERENCES)?;
    for row in stmt.query_map([],|r|r.get::<_,Option<String>>(0))? {
        if let Some(s)=row? {if !s.is_empty(){paths.insert(s.to_lowercase());}}
    }
    Ok(paths)
}

fn flat_asset(file:&Path)->bool{
    let name=file.file_stem().and_then(|s|s.to_str()).unwrap_or_default();
    let hash=["anki-","nd-","cover-","epub-","native-"].into_iter().find_map(|prefix|name.strip_prefix(prefix)).unwrap_or(name);
    uuid::Uuid::parse_str(name).is_ok() || (hash.len()==64 && hash.bytes().all(|c|c.is_ascii_hexdigit()))
}

pub fn discard(root:&Path,path:&Path){
    let Ok(rel)=relative(root,path) else{return};
    let nested=rel.starts_with(CARDS) && rel.components().count()>=3;
    if !nested && !(rel.components().count()==1 && flat_asset(path)){return;}
    if fs::remove_file(path).is_err() || !nested {return;}
    let stop=root.join("media").join(CARDS);
    for dir in path.ancestors().skip(1) {
        if dir==stop || fs::remove_dir(dir).is_err(){break}
    }
}

#[derive(Default)]
struct Pending {created:Vec<PathBuf>,old:HashSet<PathBuf>,committed:bool}
impl Drop for Pending {
    fn drop(&mut self){
        if !self.committed {
            for file in &self.created {let _=fs::remove_file(file);}
        }
    }
}
impl Pending {
    fn put(&mut self,src:&Path,dir:&Path,base:&str)->Result<PathBuf>{
        let ext=src.extension().and_then(|x|x.to_str()).context("Mídia sem extensão")?;
        ensure!(ext.len()<=8 && ext.bytes().all(|c|c.is_ascii_alphanumeric()),"Extensão inválida");
        for i in 1..=10000 {
            let filename=if i==1 {format!("{base}.{ext}")} else {format!("{base} ({i}).{ext}")};
            let dst=dir.join(filename);
            if key(src)==key(&dst){return Ok(src.to_owned())}
            if dst.try_exists()? {
                if !normal(&dst)?.is_file() || src.metadata()?.len()!=dst.metadata()?.len() ||
                    fingerprint(src)?!=fingerprint(&dst)? {continue;}
            } else if fs::hard_link(src,&dst).is_ok(){
                self.created.push(dst.clone());
            } else {
                let mut to=fs::File::create_new(&dst)?;
                self.created.push(dst.clone());
                io::copy(&mut fs::File::open(src)?,&mut to)?;
                to.sync_all()?;
                drop(to);
                ensure!(fingerprint(src)?==fingerprint(&dst)?,"Cópia de anexo incompleta");
            }
            self.old.insert(src.to_owned());
            return Ok(dst)
        }
        bail!("Há muitos anexos com o mesmo nome")
    }
}

pub fn finish(tx:Transaction<'_>,ids:Option<&[String]>)->Result<usize>{
    let db=PathBuf::from(tx.path().context("Perfil de cartões indisponível")?);
    let root=db.parent().context("Perfil de cartões inválido")?;
    let media=root.join("media");
    let mut plan=Pending::default();
    let mut count=arrange(&tx,root,ids,&mut plan)?;
    if ids.is_none(){count+=arrange_covers(&tx,root,&mut plan)?;}
    tx.commit()?;
    plan.committed=true;
    // If another writer is already using the originals, retain them for later organization.
    if !plan.old.is_empty() && let Ok(mut check)=Connection::open(&db) {
        if let Ok(locked)=check.transaction_with_behavior(TransactionBehavior::Immediate) {
            if let Ok(used)=references(&locked){
                for source in &plan.old {
                    if source.starts_with(&media) && !used.contains(&key(source)){discard(root,source)}
                }
            }
        }
    }
    Ok(count)
}

fn arrange(tx:&Connection,root:&Path,ids:Option<&[String]>,plan:&mut Pending)->Result<usize>{
    let media=root.join("media");
    normal(&media)?;
    let filter=ids.map(serde_json::to_string).transpose()?;
    let mut stmt=tx.prepare("WITH chosen AS (
        SELECT id,term,reading,deck FROM cards WHERE ?1 IS NULL OR id IN (SELECT value FROM json_each(?1))
    ), clips AS (
        SELECT e.card,e.rowid rid,e.voice,e.image,v.original,v.enhanced,
            row_number() OVER (PARTITION BY e.card ORDER BY e.created,e.rowid) n
            FROM examples e JOIN chosen a ON a.id=e.card LEFT JOIN voice_variants v ON v.example=e.id
    ), assets AS (
        SELECT c.id card,0 field,c.rowid rid,c.word_audio path,'Pronúncia' label,0 n FROM cards c
            JOIN chosen a ON c.id=a.id WHERE c.word_audio<>''
        UNION ALL SELECT card,1,rid,voice,CASE WHEN voice=enhanced THEN 'Voz realçada' ELSE 'Frase' END,n FROM clips
        UNION ALL SELECT card,2,rid,image,'Imagem',n FROM clips
        UNION ALL SELECT card,4,rid,original,'Frase',n FROM clips
        UNION ALL SELECT card,5,rid,enhanced,'Voz realçada',n FROM clips
        UNION ALL SELECT n.card,3,m.rowid,m.path,m.label,row_number() OVER (PARTITION BY n.card ORDER BY m.rowid)
            FROM anki_media m JOIN anki_notes n ON m.guid=n.guid JOIN chosen a ON a.id=n.card
    ) SELECT a.card,c.deck,c.term,c.reading,a.field,a.rid,a.path,a.label,a.n FROM assets a
        JOIN chosen c ON c.id=a.card WHERE a.path<>'' ORDER BY a.card,a.field,a.rid")?;
    let assets=stmt.query_map([filter],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,
        r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,i64>(4)? as usize,r.get::<_,i64>(5)?,
        r.get::<_,String>(6)?,r.get::<_,String>(7)?,r.get::<_,i64>(8)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    drop(stmt);
    let updates=["UPDATE cards SET word_audio=? WHERE rowid=?","UPDATE examples SET voice=? WHERE rowid=?",
        "UPDATE examples SET image=? WHERE rowid=?","UPDATE anki_media SET path=? WHERE rowid=?",
        "UPDATE voice_variants SET original=? WHERE example=(SELECT id FROM examples WHERE rowid=?)",
        "UPDATE voice_variants SET enhanced=? WHERE example=(SELECT id FROM examples WHERE rowid=?)"];
    let mut current:Option<(String,PathBuf)>=None;
    let mut known=HashMap::<String,PathBuf>::new();
    let mut count=0;
    for (card,deck,term,reading,field,row,path,name,n) in assets {
        let source=Path::new(&path);
        if !source.starts_with(&media) || !source.try_exists()? {continue;}
        relative(root,source)?;
        if current.as_ref().is_none_or(|(id,_)|id!=&card) {
            current=Some((card.clone(),folder(&media,&deck)?));
            known.clear();
        }
        let dir=&current.as_ref().unwrap().1;
        let target=if let Some(dest)=known.get(&path) {
            dest.clone()
        } else {
            let suffix=match field {
                0=>name,
                3=>format!("Anki {n:02} - {}",label(&name,16)),
                _=>format!("{name} {n:02}"),
            };
            let display=if reading.is_empty()||reading==term{term.clone()}else{format!("{term} ({reading})")};
            let room=242usize.saturating_sub(dir.to_string_lossy().encode_utf16().count()+suffix.encode_utf16().count()+20);
            let title=format!("{} - {suffix}",label(&display,room.clamp(14,50)));
            let dest=plan.put(source,dir,&title)?;
            if source!=dest {count+=1;}
            known.insert(path.clone(),dest.clone());
            dest
        };
        if source!=target {
            tx.prepare_cached(updates[field])?.execute(params![target.to_string_lossy(),row])?;
        }
    }
    Ok(count)
}

// Publish an intact file, including when several episodes share their artwork.
fn named_file(dir:&Path,title:&str,ext:&str,bytes:&[u8])->Result<PathBuf>{
    use std::io::Write;
    ensure!(!ext.is_empty() && ext.len()<=8 && ext.bytes().all(|b|b.is_ascii_alphanumeric()),"Extensão inválida");
    let title=label(title,242usize.saturating_sub(dir.to_string_lossy().encode_utf16().count()+20).clamp(16,100));
    for i in 1..=10000 {
        let name=if i==1{format!("{title}.{ext}")}else{format!("{title} ({i}).{ext}")};
        let path=dir.join(name);
        if path.try_exists()? {
            let meta=normal(&path)?;
            if meta.is_file() && meta.len()==bytes.len() as u64 && fs::read(&path)?==bytes {return Ok(path)}
            continue;
        }
        let mut file=match fs::File::create_new(&path) {
            Ok(file)=>file,
            Err(e) if e.kind()==io::ErrorKind::AlreadyExists=>continue,
            Err(e)=>return Err(e.into()),
        };
        if let Err(e)=file.write_all(bytes).and_then(|_|file.sync_all()){
            drop(file);
            let _=fs::remove_file(&path);
            return Err(e.into())
        }
        return Ok(path)
    }
    bail!("Há muitos arquivos com o mesmo nome")
}

pub fn cover(root:&Path,title:&str,data:&[u8])->Result<PathBuf>{
    let media=sub(root,"media")?;
    let dir=sub(&media,"Capas")?;
    let ext=if data.starts_with(b"RIFF"){"webp"}else if data.starts_with(b"\x89PNG"){"png"}else{"jpg"};
    named_file(&dir,&format!("{title} - Capa"),ext,data)
}

pub fn pronunciation(root:&Path,term:&str,reading:&str,source:&str,ext:&str,data:&[u8])->Result<PathBuf>{
    let media=sub(root,"media")?;
    let dir=sub(&sub(&media,"Vozes")?,"Pronúncias")?;
    let title=if reading.is_empty()||reading==term{term.to_owned()}else{format!("{term} ({reading})")};
    named_file(&dir,&format!("{title} - {source}"),ext,data)
}

fn arrange_covers(tx:&Connection,root:&Path,plan:&mut Pending)->Result<usize>{
    let media=root.join("media");
    let mut q=tx.prepare("SELECT cover,min(title) FROM (
        SELECT cover,title FROM works WHERE cover<>''
        UNION ALL SELECT i.cover,coalesce(CASE WHEN json_valid(i.result) THEN json_extract(i.result,'$.title') END,w.title)
        FROM identifications i JOIN works w ON w.id=i.work WHERE i.cover<>''
        ) GROUP BY cover")?;
    let covers=q.query_map([],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    drop(q);
    let mut count=0;
    for (file,title) in covers {
        let src=Path::new(&file);
        if src.parent()!=Some(media.as_path()) || !flat_asset(src) || !src.try_exists()? {continue}
        relative(root,src)?;
        let dst=plan.put(src,&sub(&media,"Capas")?,&format!("{} - Capa",label(&title,86)))?;
        for sql in ["UPDATE works SET cover=? WHERE cover=?","UPDATE identifications SET cover=? WHERE cover=?"] {
            tx.execute(sql,params![dst.to_string_lossy(),file])?;
        }
        count+=1;
    }
    Ok(count)
}

pub fn migrate(root:&Path,db:&mut Connection)->Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS local_media_layout (version INTEGER PRIMARY KEY)")?;
    let tx=db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if tx.prepare("SELECT 1 FROM local_media_layout WHERE version=1")?.exists([])? {return Ok(())}
    finish(tx,None)?;
    separate_unused(root,db)?;
    db.execute("INSERT OR IGNORE INTO local_media_layout VALUES(1)",[])?;
    Ok(())
}

// Preserve orphaned recordings. Only handle names generated by Nagi.
pub fn separate_unused(root:&Path,c:&mut Connection)->Result<usize>{
    let tx=c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let used=references(&tx)?;
    let media=root.join("media");
    normal(&media)?;
    let mut count=0;
    let previews=fs::read_dir(&media)?.flatten().map(|e|e.file_name().to_string_lossy().into_owned())
        .filter(|n|n.starts_with("native-")).collect();
    let labels=pronunciation::preview_names(&tx,&previews).unwrap_or_default();
    let mut counters=HashMap::new();
    for entry in fs::read_dir(&media)? {
        let src=entry?.path();
        if !flat_asset(&src) || used.contains(&key(&src)) || !normal(&src)?.is_file(){continue}
        let name=src.file_name().unwrap().to_string_lossy();
        let native=name.starts_with("native-");
        let anki=name.starts_with("anki-");
        if !native && !anki && src.metadata()?.modified()?.elapsed().map_or(true,|d|d.as_secs()<600){continue}
        let kind=match src.extension().and_then(|s|s.to_str()).unwrap_or("") {
            "webm"|"opus"|"wav"|"aac"|"flac"|"m4a"|"mp3"|"ogg"=>"Áudio",
            "webp"|"avif"|"jpg"|"jpeg"|"png"|"gif"|"svg"=>"Imagens",
            _=>"Outros",
        };
        let ext=src.extension().and_then(|s|s.to_str()).unwrap_or_default();
        if ext.is_empty() || ext.len()>8 || !ext.bytes().all(|b|b.is_ascii_alphanumeric()) {continue}
        if let Some(title)=labels.get(name.as_ref()) {
            let dir=sub(&sub(&media,"Vozes")?,"Pronúncias")?;
            let mut pending=Pending::default();
            pending.put(&src,&dir,&label(title,100))?;
            pending.committed=true;
            if fs::remove_file(&src).is_ok(){count+=1;}
            continue;
        }
        let base=sub(&media,DETACHED)?;
        let dir=if anki{sub(&sub(&base,"Anki")?,kind)?}else{sub(&base,kind)?};
        let title=if native {"Pronúncia"} else if kind=="Imagens" {"Imagem"} else {"Arquivo"};
        let next=counters.entry((dir.clone(),title,ext.to_string())).or_insert(1usize);
        let dest=loop {
            let candidate=dir.join(format!("{title} {next:03}.{ext}"));
            *next+=1;
            if !candidate.try_exists()?{break candidate;}
        };
        // A hard link is an exact copy on the same volume. Do not unlink on an error.
        if fs::hard_link(&src,&dest).is_ok() {
            if fs::remove_file(&src).is_ok(){count+=1;}
        } else if !dest.exists(){
            fs::rename(src,dest)?;
            count+=1;
        }
    }
    tx.commit()?;
    Ok(count)
}

// Resolve audio outside the write lock. A concurrent edit or a new recording
// invalidates this job instead of overwriting a newer sentence.
pub fn add_audio(root:&Path, c:&mut Connection, p:&Value)->Result<Value>{
    let id=required(p,"card")?;
    let example=text(p,"example");
    let word=example.is_empty();
    let (body,reading,prior):(String,String,String)=if word{
        c.query_row("SELECT term,reading,word_audio FROM cards WHERE id=? AND id NOT IN (SELECT card FROM card_trash)",[id],
            |r|Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?
    }else{
        c.query_row("SELECT sentence,'',voice FROM examples WHERE card=? AND id=? AND card NOT IN (SELECT card FROM card_trash)",params![id,example],
            |r|Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?
    };
    if !prior.is_empty() && Path::new(&prior).try_exists()? {return Ok(json!("kept"));}
    let speaker=if p["speaker"]==3 {3}else{2};
    let path=if word {
        let Some(path)=pronunciation::resolve(root,c,&body,if reading.is_empty(){&body}else{&reading},"")?
            else{return Ok(json!("missing"));};
        path
    }else{
        let file=components::speak(root,&json!({"sentence":body,"speaker":speaker}))?;
        file.as_str().context("Áudio indisponível")?.to_owned()
    };
    let tx=c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    ensure!(!tx.prepare("SELECT 1 FROM card_trash WHERE card=?")?.exists([id])?,"Cartão na lixeira.");
    let changed=if word{
        tx.execute("UPDATE cards SET word_audio=?,word_synth=0 WHERE id=? AND word_audio=? AND term=? AND reading=?",
            params![path,id,prior,body,reading])?
    }else{
        tx.execute("UPDATE examples SET voice=?,synth=1 WHERE id=? AND card=? AND voice=? AND sentence=?",
            params![path,example,id,prior,body])?
    };
    ensure!(changed==1,"O cartão foi alterado durante o processamento.");
    if !word {
        tx.execute("INSERT OR REPLACE INTO generated_voice(example,speaker) VALUES(?,?)",params![example,speaker])?;
    }
    finish(tx,Some(&[id.to_owned()]))?;
    Ok(json!("added"))
}
