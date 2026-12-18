CREATE TABLE IF NOT EXISTS monitor_agents (agent_id TEXT PRIMARY KEY, agent_name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, last_seen TEXT, revoked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS monitor_telemetry (id INTEGER PRIMARY KEY AUTOINCREMENT, agent_id TEXT NOT NULL, received_at TEXT NOT NULL, payload_json TEXT NOT NULL, FOREIGN KEY(agent_id) REFERENCES monitor_agents(agent_id));
CREATE INDEX IF NOT EXISTS idx_monitor_telemetry_agent_time ON monitor_telemetry(agent_id, received_at DESC);
