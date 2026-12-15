export const NEW_CANDIDATES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS hr_new_candidates (
    id SERIAL PRIMARY KEY,
    application_date DATE NOT NULL,
    full_name VARCHAR(200) NOT NULL,
    email VARCHAR(254) NOT NULL,
    cv_url TEXT NOT NULL DEFAULT '',
    birth_year INTEGER,
    gender VARCHAR(20) NOT NULL DEFAULT '',
    subject VARCHAR(30) NOT NULL CHECK (subject IN ('Coding', 'Robotics', 'Art', '4+')),
    center_id INTEGER NOT NULL REFERENCES centers(id),
    interview_scheduled BOOLEAN NOT NULL DEFAULT FALSE,
    interview_completed BOOLEAN NOT NULL DEFAULT FALSE,
    passed BOOLEAN NOT NULL DEFAULT FALSE,
    failed BOOLEAN NOT NULL DEFAULT FALSE,
    action VARCHAR(100) NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    interviewer_code VARCHAR(100) NOT NULL DEFAULT '',
    interviewer_name VARCHAR(255) NOT NULL DEFAULT '',
    interviewer_email VARCHAR(254) NOT NULL DEFAULT '',
    interview_date DATE,
    interview_time TIME,
    meet_url TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1,
    created_by_email VARCHAR(254) NOT NULL,
    updated_by_email VARCHAR(254) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (NOT (passed AND failed)),
    CHECK (NOT (passed OR failed) OR interview_completed),
    CHECK (NOT interview_completed OR interview_scheduled)
  );
  CREATE INDEX IF NOT EXISTS hr_new_candidates_center_idx ON hr_new_candidates(center_id);
  CREATE INDEX IF NOT EXISTS hr_new_candidates_interviewer_idx ON hr_new_candidates(LOWER(interviewer_email));
  CREATE INDEX IF NOT EXISTS hr_new_candidates_created_idx ON hr_new_candidates(created_at DESC, id DESC);
  CREATE TABLE IF NOT EXISTS hr_candidate_email_sends (
    id UUID PRIMARY KEY,
    candidate_id INTEGER NOT NULL REFERENCES hr_new_candidates(id),
    email_type VARCHAR(20) NOT NULL CHECK (email_type IN ('interview', 'pass', 'fail')),
    candidate_version INTEGER NOT NULL,
    requested_by_email VARCHAR(254) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
    message_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
  );
  CREATE UNIQUE INDEX IF NOT EXISTS hr_candidate_email_active_idx
    ON hr_candidate_email_sends(candidate_id, email_type, candidate_version) WHERE status IN ('sending', 'sent');
  INSERT INTO app_screens (route_path, label, group_name, sort_order, description, is_active)
    VALUES ('/admin/hr-new-candidates', 'Thông tin ứng viên mới', 'Đào tạo đầu vào', 5,
      'HR/Super Admin quản lý tuyển dụng; Leader cập nhật tiến trình và ghi chú trong phạm vi phụ trách.', TRUE)
    ON CONFLICT (route_path) DO UPDATE SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
      description = EXCLUDED.description, is_active = TRUE;
`
