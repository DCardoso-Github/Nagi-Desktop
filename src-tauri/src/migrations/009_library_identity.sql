-- Rehearsal only. Included exclusively in the migration tests.
-- A folder is not evidence for joining adaptations. Keep each legacy edition
-- separate pending review. Never rewrite works, parts, series or media paths.
CREATE TABLE library_franchises (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK(length(trim(title)) > 0)
);
CREATE TABLE library_adaptations (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    franchise TEXT REFERENCES library_franchises(id) ON DELETE SET NULL,
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0)
);
CREATE INDEX library_franchise_members ON library_adaptations(franchise,kind,id);
CREATE TABLE library_edition_links (
    edition TEXT PRIMARY KEY NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
    adaptation TEXT NOT NULL REFERENCES library_adaptations(id),
    state TEXT NOT NULL CHECK(state IN ('provisional','confirmed'))
);
CREATE INDEX library_adaptation_editions ON library_edition_links(adaptation,edition);

INSERT INTO library_adaptations(id,kind,title)
SELECT 'edition:' || e.id, e.kind, s.name
FROM editions e JOIN series s ON s.id = e.series;
INSERT INTO library_edition_links(edition,adaptation,state)
SELECT id,'edition:' || id,'provisional' FROM editions;

-- Keep every candidate visible. A human can resolve conflicting legacy numbers
-- before a unique position is enforced. Seasons 1 and unspecified share a slot.
CREATE VIEW library_number_conflicts AS
WITH numbered AS (
    SELECT p.edition, p.work, p.number,
        CASE WHEN json_valid(d.plan) THEN json_extract(d.plan,'$.axis') END AS axis,
        CASE WHEN json_valid(d.plan) THEN json_extract(d.plan,'$.season') END AS season
    FROM parts p LEFT JOIN library_decisions d ON d.work=p.work
    WHERE p.number IS NOT NULL
)
SELECT edition, coalesce(axis,'unknown') AS unit, coalesce(season,1) AS season_no,
       number, count(*) AS affected
FROM numbered
GROUP BY edition, coalesce(axis,'unknown'), coalesce(season,1), number
HAVING count(*) > 1;

CREATE TABLE library_clock (
    domain TEXT PRIMARY KEY NOT NULL,
    revision INTEGER NOT NULL CHECK(revision >= 0)
);
INSERT INTO library_clock VALUES ('identity',0);
CREATE TRIGGER library_changed_adaptation AFTER UPDATE ON library_adaptations
BEGIN
    UPDATE library_clock SET revision=revision+1 WHERE domain='identity';
END;
CREATE TRIGGER library_changed_edition_link AFTER UPDATE ON library_edition_links
BEGIN
    UPDATE library_clock SET revision=revision+1 WHERE domain='identity';
END;
CREATE TRIGGER library_insert_franchise AFTER INSERT ON library_franchises
BEGIN
    UPDATE library_clock SET revision=revision+1 WHERE domain='identity';
END;
CREATE TRIGGER library_update_franchise AFTER UPDATE ON library_franchises
BEGIN
    UPDATE library_clock SET revision=revision+1 WHERE domain='identity';
END;
CREATE TRIGGER library_delete_franchise AFTER DELETE ON library_franchises
BEGIN
    UPDATE library_clock SET revision=revision+1 WHERE domain='identity';
END;
CREATE TRIGGER library_insert_adaptation AFTER INSERT ON library_adaptations
BEGIN
    UPDATE library_clock SET revision=revision+1 WHERE domain='identity';
END;
CREATE TRIGGER library_delete_adaptation AFTER DELETE ON library_adaptations
BEGIN
    UPDATE library_clock SET revision=revision+1 WHERE domain='identity';
END;
CREATE TRIGGER library_insert_edition_link AFTER INSERT ON library_edition_links
BEGIN
    UPDATE library_clock SET revision=revision+1 WHERE domain='identity';
END;
CREATE TRIGGER library_delete_edition_link AFTER DELETE ON library_edition_links
BEGIN
    UPDATE library_clock SET revision=revision+1 WHERE domain='identity';
END;
PRAGMA user_version = 9;
