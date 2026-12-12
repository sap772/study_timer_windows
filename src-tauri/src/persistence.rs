use crate::core::{
    FocusActivity, FocusLevel, SegmentKind, SessionRating, StudyMode, StudySegment, StudySession,
    StudySettings, StudyTask, TimerEngine,
};
use chrono::{DateTime, Utc};
use rusqlite::{params, Connection};
use serde::de::DeserializeOwned;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub struct LoadedState {
    pub sessions: Vec<StudySession>,
    pub engine: TimerEngine,
    pub settings: StudySettings,
    pub tasks: Vec<StudyTask>,
    pub notes: HashMap<String, String>,
    pub recovery_issues: Vec<String>,
}

pub struct StudyStore {
    conn: Connection,
    recovery_dir: PathBuf,
    unreadable_payloads: HashMap<String, Vec<u8>>,
    recovery_files: HashMap<String, PathBuf>,
    saved_sessions: HashMap<Uuid, StudySession>,
    saved_state_blobs: HashMap<String, Vec<u8>>,
}

impl StudyStore {
    pub fn default_data_dir() -> PathBuf {
        dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("Study")
    }

    pub fn open_default() -> Result<Self, String> {
        let dir = Self::default_data_dir();
        fs::create_dir_all(&dir).map_err(|e| format!("Failed to create data directory: {e}"))?;
        let db_path = dir.join("study.db");
        Self::open(&db_path)
    }

    pub fn open(db_path: &Path) -> Result<Self, String> {
        let conn = Connection::open(db_path)
            .map_err(|e| format!("Failed to open database {}: {e}", db_path.display()))?;
        let recovery_dir = db_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join("study.db.recovery");
        Self::init_schema(conn, recovery_dir)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        let recovery_dir =
            std::env::temp_dir().join(format!("StudyRecovery-{}", Uuid::new_v4()));
        Self::init_schema(conn, recovery_dir)
    }

    fn init_schema(conn: Connection, recovery_dir: PathBuf) -> Result<Self, String> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = FULL;
             PRAGMA foreign_keys = ON;
             CREATE TABLE IF NOT EXISTS sessions (
                 id TEXT PRIMARY KEY,
                 started_at TEXT NOT NULL,
                 finished_at TEXT,
                 subject TEXT NOT NULL,
                 detail TEXT,
                 mode TEXT NOT NULL,
                 target_seconds REAL NOT NULL,
                 rating TEXT,
                 focus_level TEXT,
                 session_notes TEXT,
                 next_session_note TEXT,
                 revisit_topic TEXT,
                 learning TEXT NOT NULL DEFAULT '',
                 improvement TEXT NOT NULL DEFAULT '',
                 revisit INTEGER NOT NULL DEFAULT 0,
                 reviewed INTEGER NOT NULL DEFAULT 0,
                 group_id TEXT
             );
             CREATE TABLE IF NOT EXISTS segments (
                 id TEXT PRIMARY KEY,
                 session_id TEXT NOT NULL,
                 started_at TEXT NOT NULL,
                 duration REAL NOT NULL,
                 kind TEXT NOT NULL,
                 ordinal INTEGER NOT NULL,
                 study_day_key TEXT,
                 focus_activity TEXT,
                 FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE
             );
             CREATE INDEX IF NOT EXISTS idx_segments_session_id ON segments(session_id, ordinal);
             CREATE TABLE IF NOT EXISTS state (
                 key TEXT PRIMARY KEY,
                 payload BLOB NOT NULL
             );",
        )
        .map_err(|e| format!("Failed to initialize database schema: {e}"))?;

        Ok(Self {
            conn,
            recovery_dir,
            unreadable_payloads: HashMap::new(),
            recovery_files: HashMap::new(),
            saved_sessions: HashMap::new(),
            saved_state_blobs: HashMap::new(),
        })
    }

    pub fn load(&mut self) -> Result<LoadedState, String> {
        self.unreadable_payloads.clear();
        let mut recovery_issues = Vec::new();

        // Load segments grouped by session_id
        let mut seg_stmt = self
            .conn
            .prepare(
                "SELECT id, session_id, started_at, duration, kind, ordinal, study_day_key, focus_activity
                 FROM segments ORDER BY ordinal ASC",
            )
            .map_err(|e| e.to_string())?;
        let mut segs_by_session: HashMap<Uuid, Vec<StudySegment>> = HashMap::new();
        let seg_rows = seg_stmt
            .query_map([], |row| {
                let id_str: String = row.get(0)?;
                let sid_str: String = row.get(1)?;
                let started_str: String = row.get(2)?;
                let duration: f64 = row.get(3)?;
                let kind_str: String = row.get(4)?;
                let study_day_key: Option<String> = row.get(6)?;
                let focus_act_str: Option<String> = row.get(7)?;
                Ok((
                    id_str,
                    sid_str,
                    started_str,
                    duration,
                    kind_str,
                    study_day_key,
                    focus_act_str,
                ))
            })
            .map_err(|e| e.to_string())?;

        for row in seg_rows {
            let (id_s, sid_s, started_s, duration, kind_s, study_day_key, focus_act_s) =
                row.map_err(|e| e.to_string())?;
            let id = Uuid::parse_str(&id_s).unwrap_or_else(|_| Uuid::new_v4());
            let sid = match Uuid::parse_str(&sid_s) {
                Ok(u) => u,
                Err(_) => continue,
            };
            let started_at = DateTime::parse_from_rfc3339(&started_s)
                .map(|d| d.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());
            let kind = match kind_s.as_str() {
                "credited" => SegmentKind::Credited,
                "pending" => SegmentKind::Pending,
                _ => SegmentKind::Excluded,
            };
            let focus_activity = focus_act_s.as_deref().and_then(|s| match s {
                "learning" | "Learning" => Some(FocusActivity::Learning),
                "practicing" | "Practicing" => Some(FocusActivity::Practicing),
                _ => None,
            });
            segs_by_session.entry(sid).or_default().push(StudySegment {
                id,
                started_at,
                duration,
                kind,
                study_day_key,
                focus_activity,
            });
        }
        drop(seg_stmt);

        // Load sessions
        let mut sess_stmt = self
            .conn
            .prepare(
                "SELECT id, started_at, finished_at, subject, detail, mode, target_seconds,
                        rating, focus_level, session_notes, next_session_note, revisit_topic,
                        learning, improvement, revisit, reviewed, group_id
                 FROM sessions ORDER BY started_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let mut sessions = Vec::new();
        let sess_rows = sess_stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, f64>(6)?,
                    row.get::<_, Option<String>>(7)?,
                    row.get::<_, Option<String>>(8)?,
                    row.get::<_, Option<String>>(9)?,
                    row.get::<_, Option<String>>(10)?,
                    row.get::<_, Option<String>>(11)?,
                    row.get::<_, String>(12)?,
                    row.get::<_, String>(13)?,
                    row.get::<_, i64>(14)?,
                    row.get::<_, i64>(15)?,
                    row.get::<_, Option<String>>(16)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        for row in sess_rows {
            let (
                id_s,
                started_s,
                finished_s,
                subject,
                detail,
                mode_s,
                target_seconds,
                rating_s,
                focus_s,
                session_notes,
                next_session_note,
                revisit_topic,
                learning,
                improvement,
                revisit,
                reviewed,
                group_s,
            ) = row.map_err(|e| e.to_string())?;
            let id = match Uuid::parse_str(&id_s) {
                Ok(u) => u,
                Err(_) => continue,
            };
            let started_at = DateTime::parse_from_rfc3339(&started_s)
                .map(|d| d.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());
            let finished_at = finished_s.and_then(|s| {
                DateTime::parse_from_rfc3339(&s)
                    .ok()
                    .map(|d| d.with_timezone(&Utc))
            });
            let mode = if mode_s == "focus" {
                StudyMode::Focus
            } else {
                StudyMode::Stopwatch
            };
            let rating: Option<SessionRating> = rating_s
                .as_deref()
                .and_then(|s| serde_json::from_str(&format!("\"{s}\"")).ok());
            let focus_level: Option<FocusLevel> = focus_s
                .as_deref()
                .and_then(|s| serde_json::from_str(&format!("\"{s}\"")).ok());
            let group_id = group_s.and_then(|s| Uuid::parse_str(&s).ok());
            let segments = segs_by_session.remove(&id).unwrap_or_default();

            sessions.push(StudySession {
                id,
                started_at,
                finished_at,
                subject,
                detail,
                mode,
                target_seconds,
                segments,
                rating,
                focus_level,
                session_notes,
                next_session_note,
                revisit_topic,
                learning,
                improvement,
                revisit: revisit != 0,
                reviewed: reviewed != 0,
                group_id,
            });
        }
        drop(sess_stmt);

        self.saved_sessions = sessions.iter().map(|s| (s.id, s.clone())).collect();

        // Load state blobs
        let mut state_stmt = self
            .conn
            .prepare("SELECT key, payload FROM state")
            .map_err(|e| e.to_string())?;
        let mut raw_states: HashMap<String, Vec<u8>> = HashMap::new();
        let state_rows = state_stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, Vec<u8>>(1)?))
            })
            .map_err(|e| e.to_string())?;
        for row in state_rows {
            let (k, v) = row.map_err(|e| e.to_string())?;
            raw_states.insert(k, v);
        }
        drop(state_stmt);
        self.saved_state_blobs = raw_states.clone();

        let mut engine: TimerEngine =
            self.decode_state("timer", &raw_states, &mut recovery_issues);
        engine.recover();
        let settings: StudySettings =
            self.decode_state("settings", &raw_states, &mut recovery_issues);
        let tasks: Vec<StudyTask> = self.decode_state("tasks", &raw_states, &mut recovery_issues);
        let notes: HashMap<String, String> =
            self.decode_state("notes", &raw_states, &mut recovery_issues);

        Ok(LoadedState {
            sessions,
            engine,
            settings,
            tasks,
            notes,
            recovery_issues,
        })
    }

    fn decode_state<T: DeserializeOwned + Default>(
        &mut self,
        key: &str,
        raw_states: &HashMap<String, Vec<u8>>,
        issues: &mut Vec<String>,
    ) -> T {
        let Some(bytes) = raw_states.get(key) else {
            return T::default();
        };
        match serde_json::from_slice::<T>(bytes) {
            Ok(val) => val,
            Err(_) => {
                self.unreadable_payloads
                    .insert(key.to_string(), bytes.clone());
                issues.push(key.to_string());
                T::default()
            }
        }
    }

    pub fn save(
        &mut self,
        sessions: &[StudySession],
        engine: &TimerEngine,
        settings: &StudySettings,
        tasks: Option<&[StudyTask]>,
        deleting: &HashSet<Uuid>,
        notes: Option<&HashMap<String, String>>,
    ) -> Result<(), String> {
        if let Some(active_id) = engine.session.as_ref().map(|s| s.id) {
            if deleting.contains(&active_id) {
                return Err("Cannot delete a session still referenced by the timer.".to_string());
            }
        }

        let mut replacements: HashMap<String, Vec<u8>> = HashMap::new();
        replacements.insert("timer".to_string(), encode_json(engine)?);
        replacements.insert("settings".to_string(), encode_json(settings)?);
        if let Some(t) = tasks {
            replacements.insert("tasks".to_string(), encode_json(t)?);
        }
        if let Some(n) = notes {
            replacements.insert("notes".to_string(), encode_json(n)?);
        }

        // Preserve any unreadable originals before staging replacements
        let archived_keys: Vec<String> = replacements
            .keys()
            .filter(|k| self.unreadable_payloads.contains_key(*k))
            .cloned()
            .collect();
        for key in &archived_keys {
            if let Some(bytes) = self.unreadable_payloads.get(key).cloned() {
                self.preserve_for_recovery(key, &bytes)?;
            }
        }

        let changed_sessions: Vec<&StudySession> = sessions
            .iter()
            .filter(|s| !deleting.contains(&s.id) && self.saved_sessions.get(&s.id) != Some(*s))
            .collect();
        let changed_states: Vec<(&String, &Vec<u8>)> = replacements
            .iter()
            .filter(|(k, v)| self.saved_state_blobs.get(*k) != Some(*v))
            .collect();

        if deleting.is_empty() && changed_sessions.is_empty() && changed_states.is_empty() {
            return Ok(());
        }

        let tx = self.conn.transaction().map_err(|e| e.to_string())?;

        for id in deleting {
            let id_str = id.to_string();
            tx.execute("DELETE FROM segments WHERE session_id = ?1", params![id_str])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM sessions WHERE id = ?1", params![id_str])
                .map_err(|e| e.to_string())?;
        }

        for s in &changed_sessions {
            let sid = s.id.to_string();
            let mode_str = match s.mode {
                StudyMode::Focus => "focus",
                StudyMode::Stopwatch => "stopwatch",
            };
            let rating_str = s
                .rating
                .and_then(|r| serde_json::to_string(&r).ok())
                .map(|v| v.trim_matches('"').to_string());
            let focus_str = s
                .focus_level
                .and_then(|f| serde_json::to_string(&f).ok())
                .map(|v| v.trim_matches('"').to_string());
            tx.execute(
                "INSERT INTO sessions (
                    id, started_at, finished_at, subject, detail, mode, target_seconds,
                    rating, focus_level, session_notes, next_session_note, revisit_topic,
                    learning, improvement, revisit, reviewed, group_id
                 ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)
                 ON CONFLICT(id) DO UPDATE SET
                    started_at=excluded.started_at,
                    finished_at=excluded.finished_at,
                    subject=excluded.subject,
                    detail=excluded.detail,
                    mode=excluded.mode,
                    target_seconds=excluded.target_seconds,
                    rating=excluded.rating,
                    focus_level=excluded.focus_level,
                    session_notes=excluded.session_notes,
                    next_session_note=excluded.next_session_note,
                    revisit_topic=excluded.revisit_topic,
                    learning=excluded.learning,
                    improvement=excluded.improvement,
                    revisit=excluded.revisit,
                    reviewed=excluded.reviewed,
                    group_id=excluded.group_id",
                params![
                    sid,
                    s.started_at.to_rfc3339(),
                    s.finished_at.map(|d| d.to_rfc3339()),
                    s.subject,
                    s.display_detail(),
                    mode_str,
                    s.target_seconds,
                    rating_str,
                    focus_str,
                    s.session_notes,
                    s.next_session_note,
                    s.display_revisit_topic(),
                    s.learning,
                    s.improvement,
                    if s.revisit { 1 } else { 0 },
                    if s.reviewed { 1 } else { 0 },
                    s.group_id.map(|u| u.to_string()),
                ],
            )
            .map_err(|e| e.to_string())?;

            tx.execute("DELETE FROM segments WHERE session_id = ?1", params![sid])
                .map_err(|e| e.to_string())?;
            for (ordinal, seg) in s.segments.iter().enumerate() {
                let kind_str = match seg.kind {
                    SegmentKind::Credited => "credited",
                    SegmentKind::Pending => "pending",
                    SegmentKind::Excluded => "excluded",
                };
                let act_str = seg.focus_activity.map(|a| match a {
                    FocusActivity::Learning => "learning",
                    FocusActivity::Practicing => "practicing",
                });
                tx.execute(
                    "INSERT INTO segments (id, session_id, started_at, duration, kind, ordinal, study_day_key, focus_activity)
                     VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
                    params![
                        seg.id.to_string(),
                        sid,
                        seg.started_at.to_rfc3339(),
                        seg.duration,
                        kind_str,
                        ordinal as i64,
                        seg.study_day_key,
                        act_str,
                    ],
                )
                .map_err(|e| e.to_string())?;
            }
        }

        for (key, payload) in &changed_states {
            tx.execute(
                "INSERT INTO state (key, payload) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET payload = excluded.payload",
                params![key, payload],
            )
            .map_err(|e| e.to_string())?;
        }

        tx.commit().map_err(|e| e.to_string())?;

        // Advance comparison caches only after a successful commit
        for key in archived_keys {
            self.unreadable_payloads.remove(&key);
            self.recovery_files.remove(&key);
        }
        for s in changed_sessions {
            self.saved_sessions.insert(s.id, s.clone());
        }
        for id in deleting {
            self.saved_sessions.remove(id);
        }
        for (k, v) in replacements {
            self.saved_state_blobs.insert(k, v);
        }
        Ok(())
    }

    fn preserve_for_recovery(&mut self, key: &str, bytes: &[u8]) -> Result<(), String> {
        fs::create_dir_all(&self.recovery_dir)
            .map_err(|e| format!("Failed to create recovery folder: {e}"))?;
        let path = self.recovery_files.get(key).cloned().unwrap_or_else(|| {
            self.recovery_dir
                .join(format!("{}-{}.json", key, Uuid::new_v4()))
        });
        if !path.exists() {
            fs::write(&path, bytes).map_err(|e| format!("Failed to write recovery backup: {e}"))?;
        }
        let verified = fs::read(&path).map_err(|e| e.to_string())?;
        if verified != bytes {
            return Err(
                "The original saved data could not be preserved. Its replacement was not saved."
                    .to_string(),
            );
        }
        self.recovery_files.insert(key.to_string(), path);
        Ok(())
    }
}

fn encode_json<T: Serialize + ?Sized>(value: &T) -> Result<Vec<u8>, String> {
    serde_json::to_vec(value).map_err(|e| format!("JSON encode error: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::TimeSample;

    #[test]
    fn save_and_reload_roundtrip() {
        let mut store = StudyStore::open_in_memory().unwrap();
        let mut engine = TimerEngine::default();
        let settings = StudySettings::default();
        let now = Utc::now();
        engine.start(
            StudyMode::Focus,
            1500.0,
            "Biology",
            TimeSample::new(now, 0.0, Some(0.0)),
            None,
            Some(FocusActivity::Learning),
        );
        engine.tick(
            TimeSample::new(now + chrono::Duration::seconds(120), 120.0, Some(120.0)),
            0.0,
            &settings,
        );
        engine.finish(TimeSample::new(
            now + chrono::Duration::seconds(120),
            120.0,
            Some(120.0),
        ));
        let session = engine.session.clone().unwrap();
        store
            .save(
                &[session.clone()],
                &engine,
                &settings,
                Some(&[]),
                &HashSet::new(),
                Some(&HashMap::new()),
            )
            .unwrap();

        let loaded = store.load().unwrap();
        assert_eq!(loaded.sessions.len(), 1);
        assert_eq!(loaded.sessions[0].subject, "Biology");
        assert!((loaded.sessions[0].studied_seconds() - 120.0).abs() < 0.01);
        assert!(loaded.recovery_issues.is_empty());
    }
}
