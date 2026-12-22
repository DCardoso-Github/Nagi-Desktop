"""Seed the separate Windows dev profile from an existing Nagi installation."""
from contextlib import closing
from pathlib import Path
import hashlib
import json
import os
import shutil
import sqlite3
import sys
import tempfile

COMPONENTS = ("runtime", "voice", "ocr", "speech", "alignment", "fushi-subs", "voicevox", "cuda13")


def checked(path):
    if path.is_symlink() or path.is_junction() or path.resolve() != path:
        raise ValueError(f"Caminho redirecionado: {path}")
    return path


def read_db(path):
    checked(path)
    for suffix in ("-wal", "-journal"):
        extra = Path(str(path) + suffix)
        if extra.exists() and extra.stat().st_size:
            raise RuntimeError(f"Banco em uso: {path}. Feche a versão instalada e tente novamente.")
    return sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True)


def dev_db(path):
    # Do not create a new dev profile or redirect an existing one.
    db = sqlite3.connect(checked(path).as_uri() + "?mode=rw", uri=True, timeout=15)
    db.execute("PRAGMA trusted_schema=OFF")
    return db


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").digest()


def files(folder):
    for path in checked(folder).iterdir():
        checked(path)
        if path.is_dir():
            yield from files(path)
        elif path.is_file():
            yield path


def seed_group(src, dev, relative):
    base = src / relative
    if not base.is_dir():
        return 0
    target = checked(dev / relative)
    count = total = new = 0
    # Directories only appear as available to Nagi after verification.
    with tempfile.TemporaryDirectory(prefix="nagi-stage-", dir=dev) as temp:
        stage = Path(temp)
        for path in files(base):
            sub = path.relative_to(base)
            if relative == "articles" and (path.suffix != ".sqlite" or len(path.stem) != 64):
                continue
            if relative == "media/Vozes" and path.suffix.lower() not in (".wav", ".ogg", ".mp3", ".opus"):
                continue
            dest = checked(target / sub)
            if dest.exists():
                if sha(path) != sha(dest):
                    raise FileExistsError(f"Arquivo local diferente, preservado: {dest}")
            else:
                tmp = stage / sub
                tmp.parent.mkdir(exist_ok=True, parents=True)
                shutil.copy2(path, tmp)
                if sha(tmp) != sha(path):
                    raise IOError(f"Falha de verificação: {path}")
                new += 1
            count += 1
            total += path.stat().st_size
        if new:
            target.parent.mkdir(exist_ok=True, parents=True)
            if target.exists():
                for tmp in files(stage):
                    dest = checked(target / tmp.relative_to(stage))
                    dest.parent.mkdir(exist_ok=True, parents=True)
                    tmp.rename(dest)  # On Windows this cannot replace another file.
            else:
                stage.rename(target)
    print(f"{relative}: {count} verificados, {new} copiados, {total} bytes")
    return total


def lexicon(src, dev):
    location = src / "lexicon.sqlite"
    query = "SELECT title,revision,entries FROM packages ORDER BY title"
    with closing(read_db(location)) as original, closing(dev_db(dev / "lexicon.sqlite")) as db:
        packages = original.execute(query).fetchall()
        if not packages:
            raise ValueError("Acervo instalado vazio")
        if db.execute(query).fetchall() != packages:
            for table in ("packages", "terms", "term_details", "meta", "import_log",
                          "levels", "lex_art", "lex_figures"):
                if db.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone():
                    raise ValueError("O perfil dev já possui dados de dicionários. Acervo preservado.")
            # dict::db creates preferences even when no dictionary has been imported yet.
            prefs = db.execute("SELECT title,priority,enabled FROM preferences ORDER BY priority").fetchall()
            defaults = Path(__file__).resolve().parents[1] / "src-tauri/src/dictionaries.json"
            initial = [(r["title"], i, int(r["enabled"]))
                       for i, r in enumerate(json.loads(defaults.read_text("utf8")))]
            if prefs and prefs != initial:
                raise ValueError("Prioridades de dicionários personalizadas no perfil dev. Acervo preservado.")
            original.backup(db, pages=4096, sleep=0.05)
        if db.execute(query).fetchall() != packages or db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise IOError("Falha na verificação dos dicionários")
        enabled = db.execute("SELECT count(*) FROM preferences WHERE enabled=1").fetchone()[0]
        print(f"Dicionários: {len(packages)}, ativos: {enabled}, entradas: {sum(row[2] for row in packages)}")
    return location.stat().st_size


def set_voice(dev):
    path = dev / "componentes-022/voice/android.db"
    if not path.is_file():
        return
    with closing(read_db(path)) as bank:
        if not bank.execute("""SELECT 1 FROM entries e JOIN android a
            ON a.source=e.source AND a.file=e.file WHERE length(a.data)>80 LIMIT 1""").fetchone():
            raise ValueError("Banco de pronúncia vazio")
    with closing(dev_db(dev / "study.sqlite")) as db, db:
        db.execute("INSERT OR IGNORE INTO settings(key,value) VALUES('pronunciation',?)", (str(path),))
        print("Pronúncia:", db.execute("SELECT value FROM settings WHERE key='pronunciation'").fetchone()[0])


def main():
    sys.stdout.reconfigure(encoding="utf8")
    if os.name != "nt":
        raise RuntimeError("Requer Windows")
    local = Path(sys.argv[1]).resolve()
    src = checked(local / "local.nagi.immersao")
    dev = checked(local / "local.nagi.immersao.dev")
    if src.samefile(dev) or not (dev / "study.sqlite").is_file():
        raise ValueError("Abra o executor dev pelo menos uma vez antes da cópia")
    for name in ("study.sqlite", "lexicon.sqlite"):
        if (src / name).samefile(dev / name):
            raise ValueError("Os bancos dos perfis devem ser independentes")
    total = 0
    for key in COMPONENTS:
        total += seed_group(src, dev, "componentes-022/" + key)
        if key == "voice":
            set_voice(dev)
    total += seed_group(src, dev, "media/Vozes")
    total += seed_group(src, dev, "articles")
    total += lexicon(src, dev)
    print("Total verificado em bytes:", total)


if __name__ == "__main__":
    main()
