mod accelerator;
mod anki;
mod articles;
pub use anki::import_deck;
pub use articles::index as index_articles;
mod catalog;
mod dossier;
mod film_catalog;
mod episode_chapters;
mod components;
mod updates;
mod storage;
mod data;
mod collection_v2;
mod card_care;
#[cfg(windows)]
mod listen_keys;
mod reader;
mod editorial;
#[cfg(test)]
mod editorial_tests;
mod card_media;
mod desktop;
mod tray;
mod dict;
mod level;
mod dict_art;
mod inflection;
pub use dict_art::supplement as index_illustrations;
mod examples;
mod capture;
mod instant;
mod learning;
mod library;
mod manga;
mod media;
mod subtitle_audio;
mod speech;
#[cfg(windows)]
mod mpv;
mod narration;
mod online;
mod stream;
mod torrent;
mod packs;
mod playback;
mod portable;
mod pronunciation;
mod review;
mod study_actions;
mod study_simulation;
mod recycle;
mod study;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod home_tests;
#[cfg(test)]
mod library_identity_tests;
mod transfer;
mod bundle;
mod cloud;
mod handoff;
mod companion;
mod isolation;
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, params, types::ValueRef};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tauri::Manager;

fn stamp() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
fn text<'a>(p: &'a Value, key: &str) -> &'a str {
    p[key].as_str().unwrap_or("")
}
fn required<'a>(v: &'a Value, key: &str) -> Result<&'a str> {
    let s = text(v, key);
    ensure!(!s.trim().is_empty(), "Preencha o campo {key}");
    Ok(s)
}
fn rows<P: rusqlite::Params>(c: &Connection, sql: &str, p: P) -> Result<Value> {
    let mut stmt = c.prepare(sql)?;
    let keys = stmt
        .column_names()
        .map(|k| k.to_string())
        .collect::<Vec<_>>();
    let out = stmt
        .query_map(p, |r| {
            let mut row = serde_json::Map::with_capacity(keys.len());
            for (i, k) in keys.iter().enumerate() {
                let value = match r.get_ref(i)? {
                    ValueRef::Integer(n) => Value::from(n),
                    ValueRef::Real(n) => Value::from(n),
                    ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
                    _ => Value::Null,
                };
                row.insert(k.clone(), value);
            }
            Ok(Value::Object(row))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(Value::Array(out))
}
fn event(c: &Connection, kind: &str, id: &str, p: &Value) -> Result<()> {
    c.execute(
        "INSERT INTO changes(id,kind,object,payload,stamp) VALUES(?,?,?,?,?)",
        params![
            uuid::Uuid::new_v4().to_string(),
            kind,
            id,
            p.to_string(),
            stamp()
        ],
    )?;
    Ok(())
}
pub fn import_package(root: &Path, path: &Path) -> Result<Value> {
    std::fs::create_dir_all(root)?;
    let _guard=components::DICTIONARIES.lock().map_err(|_|anyhow::anyhow!("Dicionários ocupados"))?;
    let mut db = dict::db(root)?;
    let file = path.file_name().context("Nome ausente")?.to_string_lossy();
    let result = dict::import(&mut db, path).map(|mut info| {
        match articles::index(root, path, true) {
            Ok(n) => info["articles"] = json!(n),
            Err(e) => info["articleError"] = json!(format!("{e:#}")),
        }
        info
    });
    let (note, total) = match &result {
        Ok(v) => (
            if v["recovered"].as_u64().unwrap_or(0) > 0 {
                format!(
                    "{} · CRC divergente em {} bancos de acento tonal · {} linhas inválidas omitidas",
                    text(v, "title"),
                    v["recovered"],
                    v["skipped"]
                )
            } else if v["skipped"].as_u64().unwrap_or(0) > 0 {
                format!(
                    "{} · {} linhas inválidas omitidas",
                    text(v, "title"),
                    v["skipped"]
                )
            } else {
                text(v, "title").to_string()
            },
            v["count"].as_i64(),
        ),
        Err(e) => (format!("{e:#}"), None),
    };
    let note = match result
        .as_ref()
        .ok()
        .and_then(|v| v["articleError"].as_str())
    {
        Some(e) => format!("{note} · Conteúdo original indisponível ({e})"),
        None => note,
    };
    db.execute(
        "INSERT OR REPLACE INTO import_log VALUES (?,?,?,?)",
        params![file.as_ref(), note, total, stamp()],
    )?;
    result
}
fn execute(root: &Path, action: &str, p: &Value, app: Option<&tauri::AppHandle>) -> Result<Value> {
    match action {
        "cloud" => return cloud::run(root,p),
        "companion" => return companion::run(p),
        "exchange" => return handoff::run(root,&mut data::open(root)?,p),
        "components" => return components::reporting(root,p,app),
        "speak" => return components::speak(root,p),
        "aiInstalled" => return Ok(json!(portable::installed()?)),
        "installAI" => return Ok(json!(portable::install(Path::new(required(p, "path")?))?)),
        "packQuery" => return packs::query(root, p),
        "article" => return articles::read(root, p),
        "stream" => return stream::run(p),
        "catalogDetail" => return dossier::detail(root,p),
        "explore" => return catalog::search(root,p),
        "tmdb" => return film_catalog::settings(root,p),
        "catalogCover" => return Ok(json!(catalog::preview_cover(required(p,"cover")?)?)),
        "extractText" => return study::file_text(p, app),
        "writeSrt" => return study::export(p),
        "jlpt" => {
            let d = dict::db(root)?;
            let grammar = rows(
                &d,
                "SELECT term,substr(definition,1,520) definition,dict,
                        CASE WHEN length(definition)>520 THEN refid END AS more
                 FROM terms t LEFT JOIN preferences p ON p.title=t.dict
                 WHERE kind='grammar' AND COALESCE(p.enabled,1)=1 AND length(term) BETWEEN 1 AND 48
                 ORDER BY COALESCE(p.priority,99999),term,t.rowid",
                [],
            )?;
            return Ok(json!({"grammar":grammar}));
        }
        "levels" => {
            return rows(
                &dict::db(root)?,
                "SELECT term,reading,level FROM levels",
                [],
            );
        }
        "removeDictionary" => return dict::remove(root,p),
        "dictionaryPrefs" => return dict::configure(&mut dict::db(root)?, p),
        "frequencies" => {
            return rows(
                &dict::db(root)?,
                "SELECT dict,reading,info,kind FROM meta m LEFT JOIN preferences p ON p.title=m.dict WHERE term=? AND dict<>'JLPT' AND COALESCE(p.enabled,1)=1 ORDER BY COALESCE(p.priority,CASE WHEN dict LIKE 'NHK%' THEN 100001 ELSE 100002 END),dict,reading DESC,m.rowid",
                [required(p, "term")?],
            );
        }
        "patterns" => {
            return rows(
                &dict::db(root)?,
                "SELECT DISTINCT term FROM terms t LEFT JOIN preferences p ON p.title=t.dict WHERE kind='grammar' AND COALESCE(p.enabled,1)=1 AND length(term) BETWEEN 2 AND 30 ORDER BY length(term) DESC",
                [],
            );
        }
        "dictionaryImage" => {
            let id = p["id"].as_i64().context("Imagem inválida")?;
            return dict_art::get(&dict::db(root)?, id);
        }
        "lookup" => {
            return dict::search(
                &dict::db(root)?,
                text(p, "query").trim(),
                p["prefix"] == true,
            );
        }
        "import" => {
            return import_package(root, &media::verify_file(required(p, "path")?, &["zip"])?);
        }
        _ => {}
    }
    let mut c = data::open(root)?;
    Ok(match action {
        "sampleVoice" => speech::preview(&c,p)?,
        "inspectCards" => card_care::inspect(&c)?,
        "repairCards" => card_care::repair(&mut c,p)?,
        "addMissingAudio" => card_media::add_audio(root,&mut c,p)?,
        "voiceVariant" => speech::variant(root,&c,required(p,"example")?)?,
        "accelerator" => accelerator::status(root, &mut c, p)?,
        "mangaOcr" => manga::detect(root, &c, p)?,
        "library" => library::action(root, &mut c, p, app)?,
        "pageLayout" => manga::layout(&c, p)?,
        "correctBubble" => manga::correct(&mut c, p)?,
        "matchExamples" => examples::reconcile(root, &mut c, p)?,
        "resolveExample" => examples::resolve(root, &mut c, p)?,
        "playback" => playback::prepare(root, &c, p, app)?,
        "openMpv" => playback::launch(&c, p)?,
        "catalogAdd" => catalog::register(root, &mut c, p)?,
        "identify" => catalog::identify(root, &mut c, p, app)?,
        "attach" => study::attach(&c, p, app)?,
        "pauses" => study::pauses(&c, p)?,
        "evidence" => narration::evidence(root, &c, p)?,
        "narrate" => narration::part(root, &c, p)?,
        "annotations" => {
            let key = required(p, "work")?;
            let notes = rows(
                &c,
                "SELECT field,value FROM annotations WHERE work=?",
                [key],
            )?;
            let audio = study::attachment(&c, key)?.filter(|s| Path::new(s).is_file());
            if let (Some(a), Some(path)) = (app, audio.as_ref()) {
                a.asset_protocol_scope().allow_file(path)?;
            }
            let pages = rows(&c, "SELECT number,body FROM pages WHERE work=?", [key])?;
            json!({"audio":audio,"items":notes,"pages":pages,"chapters":library::chapters::list(&c,key)?})
        }
        "note" => study::note(&mut c, p)?,
        "setAudio" if p["detect"] == true => pronunciation::detect(&c)?,
        "setAudio" => pronunciation::setup(&c, text(p, "path"))?,
        "audioOptions" => {
            pronunciation::options(&c, required(p, "term")?, required(p, "reading")?)?
        }
        "pronunciation" => json!(pronunciation::resolve(
            root,
            &c,
            required(p, "term")?,
            required(p, "reading")?,
            text(p, "voice")
        )?),

        "mobilePack" => transfer::export(root, &mut c, p)?,
        "mobileVotes" => transfer::import(&mut c, p)?,
        "anki" => anki::run(root, &mut c, p, app)?,
        "installPack" => packs::install(root, &mut c, p)?,
        "jimaku" => online::jimaku(root, p)?,
        "bookmark" => online::bookmark(&mut c, p)?,
        "deck" => learning::deck(&mut c, p)?,
        "browserSnapshot" => data::collection(&c, &dict::db(root)?, true)?,
        "snapshot" => data::snapshot(&c, &dict::db(root)?)?,

        "playQueue" => json!({
            "works": data::dashboard_works(&c)?,
            "ops": rows(&c,"SELECT json_remove(value,'$.parts') op FROM settings WHERE key GLOB 'v02:*' AND json_extract(value,'$.kind') IN ('personal','evidence','reset','archive')",[])?,
        }),
        "readerBegin" => reader::begin(&mut c, p)?,
        "readerTerms" => reader::terms(&c, p)?,
        "readerStudyIndex" if p["withSettings"] == true => json!({
            "cards": reader::study_index(&c)?,
            "settings": rows(&c,"SELECT key,value FROM settings WHERE key LIKE 'study:v%' OR key='jlpt.target'",[])?
        }),
        "readerStudyIndex" => reader::study_index(&c)?,
        "homeCounts" => data::dashboard_counts(&c, &p["targets"])?,
        "homeSummary" if p["progressive"] == true => data::dashboard(&c, &p["targets"], true)?,
        "homeSummary" => data::home_with_targets(&c, &p["targets"])?,
        "instant" => review::queue(&c),
        "addWork" => data::add_work(&mut c, p)?,
        "collectionV2" => collection_v2::save(&mut c, p)?,
        "releaseCopy" => library::managed::release(&mut c, required(p,"work")?)?,
        "session" => data::session(&mut c, p)?,
        "correctSession" => {
            let id = required(p, "id")?;
            ensure!(!app.is_some_and(|a| a.state::<desktop::Audio>().in_use(id)),
                "Esta sessão ainda está em andamento. Feche o leitor para corrigi-la.");
            data::correct_session(&mut c, p)?
        }
        "exampleAudio" => data::example_audio(root, &c, p)?,
        "recoverExampleAudio" => data::recover_audio(root,&mut c,p)?,
        "capture" => data::capture(root, &mut c, p)?,
        "captureDetails" => capture::details(&c, p)?,
        "preview" => review::preview(&c, required(p, "card")?, stamp(), &p["timing"])?,
        "simulateStudy" => study_simulation::run(&c,p)?,
        "undoReview" => study_actions::undo(&mut c,p)?,
        "studyChange" => study_actions::change(&mut c,p)?,
        "grade" => review::grade(&mut c, p)?,
        "trash" => data::trash(&mut c, p)?,
        "recycleList" => recycle::all(&c)?,
        "recycleItems" => {
            if let Some(app)=app {
                ensure!(app.webview_windows().keys().all(|label|label=="main"),
                    "Feche as janelas de leitura para alterar a lixeira.");
            }
            recycle::apply(&mut c,root,p)?
        }
        "cardTrashList" => recycle::list(&c)?,
        "cardTrash" => recycle::change(&mut c,p)?,
        "cardBatch" => data::batch(&mut c, p)?,
        "edit" => data::modify(&mut c, p)?,
        "backup" => data::backup(&c, root, Path::new(required(p, "folder")?))?,
        "setting" => {
            c.execute(
                "INSERT OR REPLACE INTO settings VALUES(?,?)",
                params![required(p, "key")?, text(p, "value")],
            )?;
            json!(true)
        }
        "openWork" => {
            c.execute(
                "UPDATE jobs SET priority=? WHERE work=? AND state IN ('queued','running')",
                params![stamp(), required(p, "id")?],
            )?;
            let (path, kind, subtitle) = data::work(&c, required(p, "id")?)?;
            let file = Path::new(&path);
            ensure!(
                file.is_file(),
                "O arquivo foi movido ou não está disponível."
            );
            if let Some(a) = app {
                a.asset_protocol_scope().allow_file(file)?;
            }
            let mut v = json!({"path":path});
            if kind == "Vídeo" || kind == "Escuta" {
                v["linked"] = if subtitle.is_empty() {
                    v["chapterSubs"] = library::chapters::listening_subs(&c, required(p, "id")?)?;
                    library::chapters::linked(&c, required(p, "id")?)?
                } else {
                    json!([])
                };
                v["streams"] = media::video_tracks(file);
                if !subtitle.is_empty() && Path::new(&subtitle).is_file() {
                    v["external"] = json!(subtitle);
                }
                v["sub"] = json!(
                    library::subtitle(
                        root,
                        &c,
                        required(p, "id")?,
                        file,
                        &subtitle,
                        &v["streams"],
                        false
                    )
                    .unwrap_or_default()
                );
            } else if path.to_lowercase().ends_with(".txt") {
                v["content"] = json!(media::timed_text(file)?);
            }
            v
        }
        "episodeChapters" => episode_chapters::probe(&c, required(p, "id")?)?,
        "skipTimes" => episode_chapters::lookup(&c, p)?,
        "subtitleAudio" => {
            let (path, _, _) = data::work(&c, required(p, "id")?)?;
            json!(subtitle_audio::levels(Path::new(&path), p["index"].as_u64().unwrap_or(0))?)
        }
        "subtitleReference" => {
            let f = media::verify_file(required(p, "path")?, &["srt", "ass", "vtt"])?;
            json!(media::timed_text(&f)?)
        }
        "subs" => {
            let (path, _, _) = data::work(&c, required(p, "id")?)?;
            json!(media::subs(
                Path::new(&path),
                p["index"].as_u64().unwrap_or(0)
            )?)
        }
        "subtitle" => {
            let f = media::verify_file(required(p, "path")?, &["srt", "ass", "vtt"])?;
            let content = media::timed_text(&f)?;
            let tx = c.transaction()?;
            tx.execute(
                "UPDATE works SET subtitle=? WHERE id=?",
                params![text(p, "path"), required(p, "id")?],
            )?;
            library::pin(&tx, required(p, "id")?, text(p, "path"))?;
            tx.commit()?;
            json!(content)
        }

        _ => bail!("Ação desconhecida"),
    })
}
// SQLite has already encoded these rows. Returning an IPC JSON body avoids
// escaping the entire history into another string and parsing it a second time.
#[tauri::command]
async fn browser_history(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    payload: Value,
) -> Result<tauri::ipc::Response, String> {
    if window.label() != "cards" {
        return Err("Abra o navegador de cartões.".into());
    }
    if let Some(reason) = &app.state::<storage::Profile>().failure {
        return Err(reason.clone());
    }
    tauri::async_runtime::spawn_blocking(move || -> Result<_> {
        let _access = storage::access(&app)?;
        let db = data::open(app.state::<PathBuf>().inner())?;
        Ok(tauri::ipc::Response::new(data::browser_history(
            &db, &payload,
        )?))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn request(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    action: String,
    payload: Value,
) -> Result<Value, String> {
    let label = window.label().to_string();
    #[cfg(windows)]
    if action=="listenKeys" {
        listen_keys::set(&app,&label,payload["on"]==true)?;
        return Ok(Value::Bool(true));
    }
    if action == "background" {
        if label != "main" { return Err("Use a janela principal.".into()); }
        return tauri::async_runtime::spawn_blocking(move || {
            tray::handle(&app, &payload).map_err(|e| format!("{e:#}"))
        }).await.map_err(|e| e.to_string())?;
    }
    if app.config().identifier == "local.nagi.immersao.dev" && action == "updateDesktop" {
        return Err("Esta versão é atualizada pelo projeto local.".into());
    }
    if let Some(reason) = &app.state::<storage::Profile>().failure { return Err(reason.clone()); }
    if action=="torrent" {
        if label!="main" { return Err("Use a janela principal.".into()); }
        return torrent::run(&app,&payload).await.map_err(|e|format!("{e:#}"));
    }
    if action=="tmdb" && label!="main" {return Err("Abra os ajustes na janela principal.".into())}
    if action=="cloud" && label!="main" {return Err("Abra a sincronização na janela principal.".into())}
    if action == "storage" {
        if label != "main" { return Err("Use a janela principal.".into()); }
        return tauri::async_runtime::spawn_blocking(move || {
            storage::run(&app,&payload).map_err(|e|format!("{e:#}"))
        }).await.map_err(|e|e.to_string())?;
    }
    if action == "updateDesktop" {
        if label != "main" {
            return Err("Atualize pelo menu principal.".into());
        }
        let root = app.state::<PathBuf>().inner().clone();
        return tauri::async_runtime::spawn_blocking(move || {
            let _access=storage::access(&app).map_err(|e|e.to_string())?;
            updates::run(&app, &root, &payload).map_err(|e| format!("{e:#}"))
        }).await.map_err(|e| e.to_string())?;
    }
    if action == "readerWindow" || action == "toolWindow" || action == "audioFocus" {
        return tauri::async_runtime::spawn_blocking(move || {
            if action == "readerWindow" {
                desktop::open(&app, &payload)
            } else if action == "toolWindow" {
                desktop::tool(&app, &payload)
            } else {
                app.state::<desktop::Audio>().handle(&app, &label, &payload)
            }
            .map_err(|e| format!("{e:#}"))
        })
        .await
        .map_err(|e| e.to_string())?;
    }
    #[cfg(windows)]
    if action == "mpv" {
        return tauri::async_runtime::spawn_blocking(move || {
            mpv::handle(&app, &label, &payload).map_err(|e| format!("{e:#}"))
        })
        .await
        .map_err(|e| e.to_string())?;
    }
    let root = app.state::<PathBuf>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        use tauri::Emitter;
        let _access=storage::access(&app).map_err(|e|e.to_string())?;
        if action == "session" && label.starts_with("reader-") && payload["manual"] != true {
            if let Some(id) = payload["id"].as_str() {
                app.state::<desktop::Audio>().recording(&label, id);
            }
        }
        let result=execute(&root, &action, &payload, Some(&app)).map_err(|e| format!("{e:#}"))?;
        if matches!(action.as_str(),"removeDictionary"|"dictionaryPrefs"|"import"|"setAudio"|"capture"|"installPack") {
            let _ = app.emit("nagi-resources", ());
        }
        if (action=="cloud" && (payload["op"]=="sync" || payload["cmd"]=="commit")) || matches!(action.as_str(),"mobileVotes"|"installPack"|"grade"|"undoReview"|"studyChange"|"deck"|"edit"|"cardBatch"|"cardTrash"|"trash"|"recycleItems") {
            let _ = app.emit("nagi-learning",json!({"window":label}));
        }
        if action=="capture" && result["duplicate"]!=true {
            let _ = app.emit("nagi-captured",json!({"window":label,"session":payload["session"],"work":payload["work"],"card":result["card"],"example":result["example"]}));
        } else if action=="session" && label!="main" && result["ignored"]!=true {
            let _ = app.emit_to("main","nagi-progress", &payload);
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            #[cfg(debug_assertions)]
            if std::env::var_os("NAGI_TEST_HOME").is_some()
                && std::env::var_os("NAGI_TEST_HIDDEN").is_some()
            {
                if let Some(window) = app.get_webview_window("main") {
                    window.hide()?;
                }
            }
            let root = app.path().app_local_data_dir()?;
            if option_env!("VITE_NAGI_LOCAL") == Some("1")
                && app.config().identifier != "local.nagi.immersao.dev"
            {
                return Err("Perfil local não configurado. Compile com npm run local:build.".into());
            }
            #[cfg(debug_assertions)]
            let root = std::env::var_os("NAGI_TEST_HOME")
                .map(PathBuf::from)
                .unwrap_or(root);
            let config = root.clone();
            std::fs::create_dir_all(&config)?;
            let chosen = storage::resolve(&config);
            let failure = chosen.as_ref().err().map(|e|format!("{e:#}"));
            let root = chosen.unwrap_or_else(|_|config.clone());
            let blocked = failure.is_some();
            app.manage(storage::Profile { config, failure });
            if !blocked {
                let mut db=data::open(&root)?;
                pronunciation::first_run(&db)?;
                // A locked or unavailable attachment must not prevent opening the app.
                if let Err(err)=card_media::migrate(&root,&mut db) {
                    eprintln!("Organização de mídia pendente: {err}");
                }
                dict::db(&root)?;
            }
            app.asset_protocol_scope()
                .allow_directory(root.join("media"), true)?;
            app.manage(root);
            app.manage(torrent::Engine::default());
            app.manage(desktop::Audio::default());
            Ok(())
        })
        .on_window_event(|window, e| {
            if matches!(e, tauri::WindowEvent::Destroyed) {
                let label = window.label().to_owned();
                let app = window.app_handle().clone();
                tauri::async_runtime::spawn_blocking(move || {
                    #[cfg(windows)]
                    {
                        let _=listen_keys::set(&app,&label,false);
                        mpv::shutdown(&label);
                    }
                    app.state::<desktop::Audio>().release(&app, &label, None);
                });
            }
        })
        .invoke_handler(tauri::generate_handler![request, browser_history])
        .run(tauri::generate_context!())
        .expect("Falha ao iniciar Nagi");
}
