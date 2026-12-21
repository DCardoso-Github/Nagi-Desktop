fn main() -> anyhow::Result<()> {
    let mut args = std::env::args_os().skip(1);
    let root = std::path::PathBuf::from(args.next().expect("Pasta do perfil"));
    let mut count = 0;
    let mut failed = 0;
    let mut import = false;
    for file in args {
        if file == "--import" {
            import = true;
            continue;
        }
        let path = std::path::Path::new(&file);
        if import {
            println!("{}", nagi_lib::import_package(&root, path)?);
            continue;
        }
        match nagi_lib::index_articles(&root, path, false) {
            Ok(n) => {
                count += n;
                if n > 0 {
                    println!("{n} {}", path.display());
                }
            }
            Err(e) => {
                failed += 1;
                eprintln!("{} {e:#}", path.display());
            }
        }
    }
    println!("{count} registros, {failed} erros");
    anyhow::ensure!(failed == 0, "Há erros");
    Ok(())
}
