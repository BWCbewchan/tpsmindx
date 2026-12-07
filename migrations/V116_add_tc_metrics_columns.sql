-- Migration V116: Thêm các cột chỉ số đánh giá cho vai trò Teacher Coordinator (TC)
ALTER TABLE leader_evaluation_metrics
ADD COLUMN IF NOT EXISTS class_open_rate_raw VARCHAR(50),
ADD COLUMN IF NOT EXISTS class_open_rate_score NUMERIC(3, 1),
ADD COLUMN IF NOT EXISTS realtime_schedule_rate_raw VARCHAR(50),
ADD COLUMN IF NOT EXISTS realtime_schedule_rate_score NUMERIC(3, 1),
ADD COLUMN IF NOT EXISTS class_3plus_teachers_raw VARCHAR(50),
ADD COLUMN IF NOT EXISTS class_3plus_teachers_score NUMERIC(3, 1),
ADD COLUMN IF NOT EXISTS deadline_delay_raw VARCHAR(50),
ADD COLUMN IF NOT EXISTS deadline_delay_score NUMERIC(3, 1);
