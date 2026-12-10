CREATE TABLE IF NOT EXISTS thoughts (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 240),
  category TEXT NOT NULL CHECK(category IN ('everyday','technology','science','language','society','nature','time','existential','philosophy','absurd')),
  style TEXT NOT NULL CHECK(style IN ('mixed','witty','thoughtful','strange','philosophical')),
  created_at TEXT NOT NULL,
  text_hash TEXT NOT NULL UNIQUE,
  embedding TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_thoughts_created_at ON thoughts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_thoughts_category_created_at ON thoughts(category, created_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  client_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL CHECK(request_count >= 1)
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits(window_start);
