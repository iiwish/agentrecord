CREATE TABLE IF NOT EXISTS recap_daily (
  day TEXT PRIMARY KEY NOT NULL,
  updated_at TEXT NOT NULL,
  is_final INTEGER NOT NULL CHECK(is_final IN (0, 1)),
  page_view INTEGER NOT NULL,
  qr_visit INTEGER NOT NULL CHECK(qr_visit BETWEEN 0 AND page_view),
  demo_open INTEGER NOT NULL,
  copy_ai INTEGER NOT NULL,
  copy_terminal INTEGER NOT NULL,
  copy_failed INTEGER NOT NULL,
  github_click INTEGER NOT NULL,
  poster_download INTEGER NOT NULL,
  web_views INTEGER NOT NULL,
  web_visits INTEGER NOT NULL CHECK(web_visits BETWEEN 0 AND web_views),
  web_nonbot_views INTEGER NOT NULL,
  web_nonbot_visits INTEGER NOT NULL CHECK(web_nonbot_visits BETWEEN 0 AND web_nonbot_views),
  breakdown TEXT NOT NULL CHECK(json_valid(breakdown)),
  performance TEXT NOT NULL CHECK(json_valid(performance))
) STRICT;
