CREATE TABLE IF NOT EXISTS check_cong_feedback_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_open BOOLEAN NOT NULL DEFAULT FALSE,
  opens_at TIMESTAMP WITH TIME ZONE,
  closes_at TIMESTAMP WITH TIME ZONE,
  opened_notified_at TIMESTAMP WITH TIME ZONE,
  updated_by_email VARCHAR(255),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO check_cong_feedback_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE check_cong_feedback_settings
  ADD COLUMN IF NOT EXISTS opened_notified_at TIMESTAMP WITH TIME ZONE;

-- Luồng cũ đã gửi thông báo ngay khi bật is_open. Đánh dấu các lịch đang mở
-- là đã thông báo để lần deploy đầu tiên không gửi trùng hàng loạt.
UPDATE check_cong_feedback_settings
SET opened_notified_at = COALESCE(opened_notified_at, updated_at, CURRENT_TIMESTAMP)
WHERE is_open IS TRUE
  AND opened_notified_at IS NULL;
