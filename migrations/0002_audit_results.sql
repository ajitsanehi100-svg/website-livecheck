CREATE TABLE IF NOT EXISTS audit_results (
 workspace_id TEXT NOT NULL,
 url_key TEXT NOT NULL,
 item_json TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY (workspace_id, url_key)
);
CREATE INDEX IF NOT EXISTS idx_audit_results_workspace_updated ON audit_results(workspace_id, updated_at DESC);
