CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(40) NOT NULL,
  email VARCHAR(191) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('fan', 'admin') NOT NULL DEFAULT 'fan',
  points INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_points (points DESC, id ASC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS matches (
  id VARCHAR(64) NOT NULL,
  title VARCHAR(160) NOT NULL,
  venue VARCHAR(160) NOT NULL DEFAULT 'Krikbuzz Stadium',
  team_a VARCHAR(80) NOT NULL,
  team_a_short VARCHAR(10) NOT NULL,
  team_b VARCHAR(80) NOT NULL,
  team_b_short VARCHAR(10) NOT NULL,
  overs_limit INT UNSIGNED NOT NULL DEFAULT 20,
  status ENUM('live', 'paused', 'innings_break', 'completed') NOT NULL DEFAULT 'live',
  current_innings TINYINT UNSIGNED NOT NULL DEFAULT 1,
  batting_team VARCHAR(80) NOT NULL,
  bowling_team VARCHAR(80) NOT NULL,
  target_runs INT UNSIGNED NULL,
  last_seq INT UNSIGNED NOT NULL DEFAULT 0,
  winner VARCHAR(120) NULL,
  result_summary VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS players (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  match_id VARCHAR(64) NOT NULL,
  team_name VARCHAR(80) NOT NULL,
  name VARCHAR(100) NOT NULL,
  role ENUM('batter', 'bowler', 'allrounder', 'keeper') NOT NULL,
  batting_order TINYINT UNSIGNED NOT NULL,
  bowling_order TINYINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_players_match_team_name (match_id, team_name, name),
  KEY idx_players_match_team_order (match_id, team_name, batting_order),
  CONSTRAINT fk_players_match FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS balls (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  match_id VARCHAR(64) NOT NULL,
  seq INT UNSIGNED NOT NULL,
  innings TINYINT UNSIGNED NOT NULL,
  over_no INT UNSIGNED NOT NULL,
  ball_in_over TINYINT UNSIGNED NOT NULL,
  legal_ball_no TINYINT UNSIGNED NOT NULL,
  is_legal BOOLEAN NOT NULL DEFAULT TRUE,
  batter_id INT UNSIGNED NOT NULL,
  non_striker_id INT UNSIGNED NULL,
  bowler_id INT UNSIGNED NOT NULL,
  runs_off_bat TINYINT UNSIGNED NOT NULL DEFAULT 0,
  extras TINYINT UNSIGNED NOT NULL DEFAULT 0,
  extra_type ENUM('none', 'wide', 'noball', 'bye', 'legbye') NOT NULL DEFAULT 'none',
  total_runs TINYINT UNSIGNED NOT NULL DEFAULT 0,
  is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type VARCHAR(32) NULL,
  dismissed_player_id INT UNSIGNED NULL,
  score_runs INT UNSIGNED NOT NULL,
  score_wickets TINYINT UNSIGNED NOT NULL,
  legal_balls_in_innings INT UNSIGNED NOT NULL,
  commentary TEXT NOT NULL,
  ai_commentary TEXT NULL,
  ai_status ENUM('pending', 'ready', 'failed', 'skipped') NOT NULL DEFAULT 'skipped',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_balls_match_seq (match_id, seq),
  KEY idx_balls_match_innings_over (match_id, innings, over_no),
  KEY idx_balls_match_innings_seq (match_id, innings, seq),
  CONSTRAINT fk_balls_match FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
  CONSTRAINT fk_balls_batter FOREIGN KEY (batter_id) REFERENCES players(id),
  CONSTRAINT fk_balls_non_striker FOREIGN KEY (non_striker_id) REFERENCES players(id),
  CONSTRAINT fk_balls_bowler FOREIGN KEY (bowler_id) REFERENCES players(id),
  CONSTRAINT fk_balls_dismissed FOREIGN KEY (dismissed_player_id) REFERENCES players(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS predictions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  match_id VARCHAR(64) NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  innings TINYINT UNSIGNED NOT NULL,
  over_no INT UNSIGNED NOT NULL,
  prediction_type ENUM('over_runs_band', 'over_wicket') NOT NULL,
  predicted_value VARCHAR(32) NOT NULL,
  status ENUM('pending', 'won', 'lost', 'void') NOT NULL DEFAULT 'pending',
  points_awarded INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  settled_at TIMESTAMP NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pred_unique (match_id, user_id, innings, over_no, prediction_type),
  KEY idx_pred_settle (match_id, innings, over_no, status),
  KEY idx_pred_user_match (user_id, match_id, created_at DESC),
  CONSTRAINT fk_pred_match FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
  CONSTRAINT fk_pred_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS point_ledger (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  prediction_id BIGINT UNSIGNED NOT NULL,
  delta INT NOT NULL,
  reason VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ledger_prediction (prediction_id),
  KEY idx_ledger_user (user_id, created_at DESC),
  CONSTRAINT fk_ledger_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ledger_prediction FOREIGN KEY (prediction_id) REFERENCES predictions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  match_id VARCHAR(64) NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  username VARCHAR(40) NOT NULL,
  body VARCHAR(500) NOT NULL,
  moderation_status ENUM('approved', 'flagged', 'blocked') NOT NULL DEFAULT 'approved',
  moderation_reason VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_chat_match_id (match_id, id DESC),
  CONSTRAINT fk_chat_match FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
