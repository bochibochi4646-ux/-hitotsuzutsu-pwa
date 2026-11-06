CREATE TABLE IF NOT EXISTS subscriptions (
 id TEXT PRIMARY KEY, uid TEXT NOT NULL, subscription TEXT NOT NULL,
 app_origin TEXT NOT NULL, time TEXT NOT NULL, timezone TEXT NOT NULL,
 next_at INTEGER NOT NULL, lease_until INTEGER NOT NULL DEFAULT 0,
 last_day TEXT, revoke_hash TEXT NOT NULL, last_test_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS subscriptions_due ON subscriptions(next_at);
CREATE INDEX IF NOT EXISTS subscriptions_uid ON subscriptions(uid);
CREATE TABLE IF NOT EXISTS snapshots (
 uid TEXT PRIMARY KEY, server_at TEXT NOT NULL, generation TEXT NOT NULL,
 rev INTEGER NOT NULL, counts TEXT NOT NULL, updated_at INTEGER NOT NULL
);
