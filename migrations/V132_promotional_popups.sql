-- Migration V126: Quản lý popup quảng bá & thông báo dự án mới
CREATE TABLE IF NOT EXISTS promotional_popups (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  badge VARCHAR(50),
  description TEXT NOT NULL,
  popup_type VARCHAR(50) DEFAULT 'modal_center',
  banner_image_url TEXT,
  ai_image_url TEXT,
  use_ai_image BOOLEAN DEFAULT true,
  primary_btn_text VARCHAR(100) NOT NULL,
  primary_btn_url TEXT NOT NULL,
  open_in_new_tab BOOLEAN DEFAULT false,
  secondary_btn_text VARCHAR(100),
  category_name VARCHAR(150),
  highlights_subtitle VARCHAR(255),
  highlight_items JSONB,
  tags TEXT[],
  guide_url TEXT,
  guide_text VARCHAR(100),
  audience_type VARCHAR(30) NOT NULL DEFAULT 'ALL',
  target_roles TEXT[],
  target_center_ids INT[],
  frequency_type VARCHAR(30) NOT NULL DEFAULT 'once_ever',
  priority INT DEFAULT 50,
  start_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  end_at TIMESTAMP WITH TIME ZONE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by VARCHAR(150),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS promotional_popup_user_logs (
  id SERIAL PRIMARY KEY,
  popup_id INT REFERENCES promotional_popups(id) ON DELETE CASCADE,
  user_email VARCHAR(150) NOT NULL,
  first_seen_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  seen_count INT DEFAULT 1,
  is_clicked BOOLEAN DEFAULT false,
  clicked_at TIMESTAMP WITH TIME ZONE,
  CONSTRAINT uq_popup_user UNIQUE (popup_id, user_email)
);

CREATE INDEX IF NOT EXISTS idx_popups_active_schedule ON promotional_popups(is_active, start_at, end_at, priority DESC);
CREATE INDEX IF NOT EXISTS idx_popup_user_logs ON promotional_popup_user_logs(popup_id, user_email);
