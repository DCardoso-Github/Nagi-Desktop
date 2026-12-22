use super::*;
use std::io::Write;

fn pending_item(c:&Connection, path:&Path, n:i64) -> Result<Value> {
    let check=inspect_file(c,path.to_str().unwrap())?;
    Ok(json!({"kind":"Mangá","path":path,"checked":true,"inspection":check,
        "plan":{"title":"メダリスト","axis":"volume","number":n,"manualNumber":true}}))
}
fn add(c:&mut Connection,batch:&str,version:&Value,row:&Value)->Result<Value>{
    data::add_work(c,&json!({"path":row["path"],"kind":row["kind"],"title":format!("メダリスト 第{}巻",row["plan"]["number"]),
        "plan":row["plan"],"skipExisting":true,"batch":batch,"digest":row["inspection"]["digest"],"checkpoint":version}))
}

#[test]
fn recover_after_commit_without_acknowledgement_and_undo_only_live_batch_members() -> Result<()> {
    let root = std::env::temp_dir().join(id());
    let profile=root.join("profile");
    let batch=id();
    let mut db=data::open(&profile)?;
    let mut items=Vec::new();
    for n in 1..=5 {
        let src=root.join(format!("メダリスト 第{n}巻.cbz"));
        fs::write(&src,format!("conteúdo {n}"))?;
        items.push(pending_item(&db,&src,n)?);
    }
    let copy=root.join("cópia.cbz");
    fs::copy(text(&items[2],"path"),&copy)?;
    let duplicate=pending_item(&db,&copy,3)?;
    assert_eq!(duplicate["inspection"]["digest"],items[2]["inspection"]["digest"]);
    items.push(json!({"kind":"Novel","path":root.join("Leitura 01.epub"),"checked":false,
        "plan":{"axis":"volume","title":"Leitura"},"error":"Escolha o leitor"}));
    let save=json!({"op":"saveImport","rows":items,"batch":batch,"previous":0});
    let version=draft(&db,&save)?;
    assert!(draft(&db,&save).is_err());
    let mut forged=items[1].clone();
    forged["plan"]["number"]=json!(4);
    assert!(add(&mut db,&batch,&version,&forged).is_err());
    for item in items.iter().take(3) { add(&mut db,&batch,&version,item)?; }
    drop(db);
    let mut db=data::open(&profile)?;
    let restored=draft(&db,&json!({"op":"resumeImport","batch":batch}))?;
    let first=&restored["confirmed"][0]["work"];
    let excluded=&restored["confirmed"][1]["work"];
    let third=&restored["confirmed"][2]["work"];
    data::trash(&mut db,&json!({"ids":[excluded],"restore":false}))?;
    let changed=text(&items[3],"path");
    fs::write(changed,"substituído")?;
    assert!(add(&mut db,&batch,&version,&items[3]).is_err());
    assert!(add(&mut db,&batch,&version,&items[0])?.is_null());
    let last=add(&mut db,&batch,&version,&items[4])?;
    let remaining=json!({"op":"saveImport","batch":batch,"rows":[items[3],items[5]],"previous":version});
    draft(&db,&remaining)?;
    let other=data::add_work(&mut db,&json!({"title":"Outra","kind":"Novel"}))?;
    for invalid in [json!([first,other,last]),json!([first,third,excluded,last]),json!([first,third])] {
        assert!(change_batch(&mut db,&json!({"op":"undoImport","batch":batch,"ids":invalid})).is_err());
    }
    let undo=json!({"op":"undoImport","batch":batch,"ids":[first,third,last]});
    assert_eq!(change_batch(&mut db,&undo)?,3);
    assert!(change_batch(&mut db,&undo).is_err());
    drop(db);
    let mut db=data::open(&profile)?;
    let after=draft(&db,&json!({"op":"resumeImport","batch":batch}))?;
    assert_eq!(after["rows"],remaining["rows"]);
    assert_eq!(after["confirmed"].as_array().unwrap().len(),4);
    assert!(after["confirmed"].as_array().unwrap().iter().all(|r|r["trashed"]==1));
    assert!(!db.prepare("SELECT 1 FROM settings WHERE key='trash:'||?")?.exists([other.as_str().unwrap()])?);
    assert_eq!(fs::read_to_string(changed)?,"substituído");
    assert_eq!(fs::read_to_string(&copy)?,"conteúdo 3");
    let restore=json!({"op":"restoreImport","work":third,"digest":duplicate["inspection"]["digest"]});
    assert_eq!(change_batch(&mut db,&restore)?,1);
    assert!(change_batch(&mut db,&restore).is_err());
    assert_eq!(inspect_file(&db,copy.to_str().unwrap())?["work"],*third);
    drop(db);
    fs::remove_dir_all(root)?;
    Ok(())
}

#[test]
fn inspect_epub_reader_evidence_and_preview_without_assuming_novel() -> Result<()> {
    let root=std::env::temp_dir().join(id());
    let mut db=data::open(&root)?;
    for (n,body,uncertain) in [(1,"短い".to_string(),true),(2,"日本語の長い物語".repeat(80),false)] {
        let file=root.join(format!("Leitura {n}.epub"));
        let mut zip=zip::ZipWriter::new(fs::File::create(&file)?);
        let opt=zip::write::SimpleFileOptions::default();
        zip.start_file("OPS/content.opf",opt)?;
        zip.write_all(br#"<package><manifest><item id="p" href="page.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="p"/></spine></package>"#)?;
        zip.start_file("OPS/page.xhtml",opt)?;
        write!(zip,"<html><body><p>{body}</p></body></html>")?;
        zip.finish()?;
        let path=file.to_str().unwrap();
        let i=inspect_file(&db,path)?;
        assert_eq!(i["evidence"]["uncertain"],uncertain);
        let sample=comic_format::preview(path,text(&i,"digest"))?;
        assert!(text(&sample,"text").starts_with(if uncertain{"短い"}else{"日本語"}));
        assert!(comic_format::preview(path,"stale").is_err());
        if uncertain {
            let batch=id();
            let mut row=json!({"path":path,"inspection":i,"kind":"Novel","checked":true,
                "plan":{"title":"Leitura","axis":"volume","number":1}});
            let mut previous=json!(0);
            for (chosen,changed,error) in [(false,false,""),(true,true,""),(true,false,"Falha"),(true,false,"")] {
                row["plan"]["readerChosen"]=json!(chosen);
                row["reconfirm"]=json!(changed);
                row["error"]=json!(error);
                previous=draft(&db,&json!({"op":"saveImport","batch":batch,"previous":previous,"rows":[row]}))?;
                let result=data::add_work(&mut db,&json!({"path":path,"title":"Leitura","kind":"Novel",
                    "plan":row["plan"],"batch":batch,"digest":i["digest"],"readerChosen":chosen,
                    "checkpoint":previous,"skipExisting":true}));
                if chosen && !changed && error.is_empty() {
                    assert!(result?.is_string());
                } else {
                    assert!(result.is_err());
                    assert!(committed(&db,&batch)?.as_array().unwrap().is_empty());
                }
            }
        }
    }
    drop(db);
    fs::remove_dir_all(root)?;
    Ok(())
}

#[test]
fn ocr_resume_preserves_corrected_page_and_rejects_late_writes() -> Result<()> {
    let root = std::env::temp_dir().join(id());
    let profile = root.join("profile");
    let mut db = data::open(&profile)?;
    let path = root.join("メダリスト 第１巻.cbz");
    fs::write(&path, "volume de teste")?;
    let item = pending_item(&db, &path, 1)?;
    let batch = id();
    let version = draft(&db, &json!({"op":"saveImport","batch":batch,"rows":[item]}))?;
    let key = add(&mut db, &batch, &version, &item)?;
    let job = next(&mut db)?;
    assert_eq!(job["work"], key);
    let mut other = data::open(&profile)?;
    assert!(next(&mut other)?.is_null());
    let checkpoint = |n:i64, attempt:&Value| json!({
        "op":"progress","work":key,"revision":attempt["revision"],"page":n,"done":n+1,
        "total":20,"body":if n==3 {"修正"} else {"練習"},
        "layout":{"device":"CPU","bubbles":[{"corrected":n==3}]}
    });
    for n in 0..12 {
        assert_eq!(action(&profile,&mut db,&checkpoint(n,&job),None)?,true);
    }
    drop(db);
    drop(other);
    let mut db=data::open(&profile)?;
    action(&profile,&mut db,&json!({"op":"reset"}),None)?;
    let resumed=next(&mut db)?;
    assert_eq!(resumed["work"],key);
    assert_ne!(resumed["revision"],job["revision"]);
    assert_eq!(action(&profile,&mut db,&checkpoint(12,&job),None)?,false);
    let source=load(&profile,&db,key.as_str().unwrap(),None)?;
    let pages=source["pages"].as_array().unwrap();
    assert_eq!(pages.len(),12);
    assert!(pages.iter().all(|page| page["ready"]==1 && page["number"].as_i64().unwrap()<12));
    assert!(pages.iter().any(|page| page["number"]==3 && page["body"]=="修正"));
    assert_eq!(action(&profile,&mut db,&checkpoint(12,&resumed),None)?,true);
    data::trash(&mut db,&json!({"ids":[key],"restore":false}))?;
    assert_eq!(action(&profile,&mut db,&checkpoint(13,&resumed),None)?,false);
    assert_eq!(db.query_row("SELECT count(*) FROM pages",[],|r|r.get::<_,i64>(0))?,13);
    drop(db);
    fs::remove_dir_all(root)?;
    Ok(())
}

#[test]
fn apply_catalog_to_reviewed_parts_is_atomic_and_protects_manual_choices() -> Result<()> {
    let root=std::env::temp_dir().join(id());
    let mut db=data::open(&root.join("profile"))?;
    let mut parts=Vec::new();
    for n in 1..=3 {
        let path=root.join(format!("vol-{n}.cbz"));
        fs::write(&path,n.to_string())?;
        parts.push(pending_item(&db,&path,n)?);
    }
    let batch=id();
    let version=draft(&db,&json!({"op":"saveImport","batch":batch,"rows":parts}))?;
    let mut targets=Vec::new();
    for item in &parts {
        let key=add(&mut db,&batch,&version,item)?;
        targets.push(json!({"work":key,"previous":item["plan"].to_string(),
            "local":{"title":"メダリスト","volume":item["plan"]["number"],"kind":"Mangá"}}));
    }
    let mut request=json!({"op":"save","work":targets[0]["work"],"expectedState":null,"state":"manual",
        "suggestions":[],"result":{"key":"mal:manga:129621","kind":"Mangá","provider":"MyAnimeList"},
        "local":targets[0]["local"],"apply":[targets[1],targets[2]]});
    request["apply"][1]["previous"]=json!("old");
    assert!(catalog::identify(&root,&mut db,&request,None).is_err());
    assert!(!db.prepare("SELECT 1 FROM identifications")?.exists([])?);
    request["apply"][1]=targets[2].clone();
    assert_eq!(catalog::identify(&root,&mut db,&request,None)?,true);
    request["retry"]=json!(true);
    request["state"]=json!("matched");
    assert_eq!(catalog::identify(&root,&mut db,&request,None)?,false);
    assert_eq!(db.query_row("SELECT count(*) FROM identifications WHERE state='manual'",[],|r|r.get::<_,i64>(0))?,3);
    drop(db);
    fs::remove_dir_all(root)?;
    Ok(())
}
