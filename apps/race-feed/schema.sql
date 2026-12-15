-- One read model per deployment. All heights refer to canonical CKB blocks.
CREATE TABLE IF NOT EXISTS identity (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    fingerprint TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS checkpoints (
    height INTEGER PRIMARY KEY,
    hash TEXT NOT NULL,
    time_ms INTEGER NOT NULL,
    median_ms INTEGER NOT NULL
);
-- A period has one immutable opening. Later updates append reversible versions.
CREATE TABLE IF NOT EXISTS periods (
    id INTEGER PRIMARY KEY,
    pool TEXT NOT NULL,
    period TEXT NOT NULL,
    height INTEGER NOT NULL,
    UNIQUE(pool, period)
);
CREATE INDEX IF NOT EXISTS periods_recent ON periods(height DESC, id DESC);
CREATE TABLE IF NOT EXISTS versions (
    id INTEGER PRIMARY KEY,
    pool TEXT NOT NULL,
    period TEXT NOT NULL,
    height INTEGER NOT NULL,
    point TEXT NOT NULL,
    body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS version_at ON versions(pool, period, height DESC, id DESC);
CREATE INDEX IF NOT EXISTS version_by_pool ON versions(pool, height DESC, id DESC);
CREATE INDEX IF NOT EXISTS version_height ON versions(height);
-- A transaction can create many Bets and the same lock can bet repeatedly.
CREATE TABLE IF NOT EXISTS bets (
    id INTEGER PRIMARY KEY,
    point TEXT NOT NULL UNIQUE,
    pool TEXT NOT NULL,
    period TEXT NOT NULL,
    height INTEGER NOT NULL,
    time_ms INTEGER NOT NULL,
    lock_hash TEXT NOT NULL,
    payout TEXT NOT NULL,
    choice INTEGER NOT NULL,
    stake TEXT NOT NULL,
    refund_after INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS player_recent ON bets(lock_hash, height DESC, id DESC);
CREATE INDEX IF NOT EXISTS period_bets ON bets(pool, period, height DESC, id DESC);
CREATE INDEX IF NOT EXISTS bet_height ON bets(height);
CREATE TABLE IF NOT EXISTS changes (
    id INTEGER PRIMARY KEY,
    bet_id INTEGER NOT NULL REFERENCES bets(id),
    height INTEGER NOT NULL,
    tx TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('included','returned','displaced','won','lost','rolled')),
    output INTEGER,
    paid TEXT,
    CHECK ((output IS NULL) = (paid IS NULL))
);
CREATE INDEX IF NOT EXISTS change_at ON changes(bet_id, height DESC, id DESC);
CREATE INDEX IF NOT EXISTS change_height ON changes(height);
PRAGMA user_version=1;
