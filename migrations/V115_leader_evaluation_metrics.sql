-- Migration V115: Bảng lưu trữ chỉ số đánh giá hiệu suất của Leader chuyên môn và TC theo kỳ đánh giá
CREATE TABLE IF NOT EXISTS leader_evaluation_metrics (
  id SERIAL PRIMARY KEY,
  leader_code VARCHAR(100),
  leader_email VARCHAR(255),
  role_code VARCHAR(50),
  evaluation_month VARCHAR(20) NOT NULL,
  cr46_raw VARCHAR(50),
  cr46_score NUMERIC(3, 1),
  cpr_raw VARCHAR(50),
  cpr_score NUMERIC(3, 1),
  standard_rate_raw VARCHAR(50),
  standard_rate_score NUMERIC(3, 1),
  standard_count INTEGER,
  non_standard_rate VARCHAR(50),
  tp_raw VARCHAR(50),
  tp_score NUMERIC(3, 1),
  centre_rating_raw VARCHAR(50),
  centre_rating_score NUMERIC(3, 1),
  teacher_change_raw VARCHAR(50),
  teacher_change_score NUMERIC(3, 1),
  resale_raw VARCHAR(50),
  resale_score NUMERIC(3, 1),
  overall_score NUMERIC(3, 1),
  rank VARCHAR(10),
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_leader_eval_metrics_email_month 
ON leader_evaluation_metrics (LOWER(TRIM(leader_email)), evaluation_month);

CREATE INDEX IF NOT EXISTS idx_leader_eval_metrics_month 
ON leader_evaluation_metrics (evaluation_month);
