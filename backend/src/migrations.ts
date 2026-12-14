export const migrations = [
  `
  CREATE TABLE event (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL, year INTEGER NOT NULL, event_date TEXT,
    timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    minimum INTEGER NOT NULL CHECK (minimum >= 0),
    maximum INTEGER NOT NULL CHECK (maximum >= minimum),
    welcome TEXT NOT NULL DEFAULT 'Uma surpresa especial está esperando por você!',
    audio INTEGER NOT NULL DEFAULT 1 CHECK (audio IN (0,1)),
    draw_enabled INTEGER NOT NULL DEFAULT 1 CHECK (draw_enabled IN (0,1)),
    draw_version INTEGER NOT NULL DEFAULT 0, drawn_at TEXT,
    ceremony_enabled INTEGER NOT NULL DEFAULT 0 CHECK (ceremony_enabled IN (0,1)),
    presenter_hash TEXT
  );
  INSERT INTO event(id,name,year,minimum,maximum) VALUES (1,'Amigo Secreto da Família',2026,20,50);
  CREATE TABLE participants (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, seed_key TEXT UNIQUE,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    code_hash TEXT UNIQUE, first_access_at TEXT, onboarding_completed_at TEXT,
    result_revealed_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE assignments (
    giver TEXT PRIMARY KEY REFERENCES participants(id),
    receiver TEXT UNIQUE NOT NULL REFERENCES participants(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, CHECK (giver <> receiver)
  );
  CREATE TABLE wishes (
    participant TEXT PRIMARY KEY REFERENCES participants(id),
    status TEXT NOT NULL CHECK (status IN ('PENDING','CUSTOM','SURPRISE')),
    text_content TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (status = 'CUSTOM' OR text_content = '')
  );
  CREATE TABLE media (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES wishes(participant),
    kind TEXT NOT NULL CHECK (kind IN ('image','audio')),
    mime TEXT NOT NULL CHECK (mime IN ('image/webp','audio/mp4')),
    size INTEGER NOT NULL CHECK (size > 0),
    duration REAL, content BLOB NOT NULL CHECK (length(content) = size),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((kind = 'image' AND duration IS NULL) OR (kind = 'audio' AND duration > 0))
  );
  CREATE INDEX media_owner ON media(owner);
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY, participant TEXT REFERENCES participants(id),
    role TEXT NOT NULL CHECK (role IN ('participant','presenter')),
    expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((role = 'participant' AND participant IS NOT NULL) OR (role = 'presenter' AND participant IS NULL))
  );
  CREATE INDEX sessions_participant ON sessions(participant);
  CREATE INDEX sessions_expiry ON sessions(expires_at);
  CREATE TABLE ceremony (
    id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL DEFAULT 0,
    stage TEXT NOT NULL CHECK (stage IN ('waiting','speech','delivery','finished')),
    current TEXT REFERENCES participants(id),
    CHECK ((stage IN ('waiting','finished') AND current IS NULL) OR (stage IN ('speech','delivery') AND current IS NOT NULL))
  );
  INSERT INTO ceremony(id,stage) VALUES (1,'waiting');
  CREATE TABLE rounds (
    participant TEXT PRIMARY KEY REFERENCES assignments(giver), sequence INTEGER UNIQUE NOT NULL,
    selected_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, revealed_at TEXT, delivered_at TEXT
  );
  `,
  'ALTER TABLE participants ADD COLUMN experience_step INTEGER NOT NULL DEFAULT 0 CHECK (experience_step BETWEEN 0 AND 5);',
  `
  ALTER TABLE event ADD COLUMN organizer_hash TEXT;
  CREATE TABLE organizer_sessions (
    token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL
  );
  `,
]
