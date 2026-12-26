import { Pool } from 'pg'
import { NEW_CANDIDATES_SCHEMA } from './new-candidates-schema'
import { DEFAULT_SCREEN_CATALOG_JSON } from './default-screen-catalog'
import { TRAFFIC_MONITOR_SCHEMA } from './traffic-monitor.mjs'
import { onboardingTheorySeedQuestions } from './onboarding-theory-questions'

const onboardingTheorySeedJson = JSON.stringify(
  onboardingTheorySeedQuestions.map((item, index) => ({
    question_text: item.question,
    options: item.options,
    correct_answer: item.options[item.correct],
    order_number: index + 1,
  })),
).replace(/'/g, "''")

// ============================================================
// Hệ thống Migration tự động cho TPS
// Khi chạy app, tất cả tables sẽ được tạo tự động nếu chưa có
// Thêm chức năng mới → thêm migration vào danh sách → restart app
// ============================================================

interface Migration {
  name: string
  version: number
  sql: string
}

const migrations: Migration[] = [
  {
    name: 'initial_setup_v5_complete',
    version: 1,
    sql: `
      -- 1. Function updated_at
      CREATE OR REPLACE FUNCTION update_updated_at_column()
      RETURNS TRIGGER AS $$
      BEGIN
          NEW.updated_at = CURRENT_TIMESTAMP;
          RETURN NEW;
      END;
      $$ language 'plpgsql';

      -- 2. Core Auth & System Tables
      CREATE TABLE IF NOT EXISTS roles (
        role_code VARCHAR(20) PRIMARY KEY,
        role_name VARCHAR(255) NOT NULL,
        description TEXT,
        department VARCHAR(100) DEFAULT 'Other',
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE roles ADD COLUMN IF NOT EXISTS department VARCHAR(100) DEFAULT 'Other';
      ALTER TABLE roles ADD COLUMN IF NOT EXISTS description TEXT;
      ALTER TABLE roles ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;

      CREATE TABLE IF NOT EXISTS app_users (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) NOT NULL UNIQUE,
        username VARCHAR(255),
        password_hash VARCHAR(255),
        display_name VARCHAR(255) NOT NULL,
        role VARCHAR(50) NOT NULL DEFAULT 'admin',
        auth_type VARCHAR(20) DEFAULT 'app',
        is_active BOOLEAN DEFAULT true,
        created_by VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE app_users ADD COLUMN IF NOT EXISTS username VARCHAR(255);
      ALTER TABLE app_users ADD COLUMN IF NOT EXISTS auth_type VARCHAR(20) DEFAULT 'app';
      CREATE INDEX IF NOT EXISTS idx_app_users_email ON app_users(email);
      CREATE INDEX IF NOT EXISTS idx_app_users_username ON app_users(username);

      CREATE TABLE IF NOT EXISTS app_permissions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
        route_path VARCHAR(255) NOT NULL,
        can_access BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT unique_user_route UNIQUE (user_id, route_path)
      );

      CREATE TABLE IF NOT EXISTS role_permissions (
        id SERIAL PRIMARY KEY,
        role_code VARCHAR(20) NOT NULL REFERENCES roles(role_code) ON DELETE CASCADE,
        route_path VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(role_code, route_path)
      );

      CREATE TABLE IF NOT EXISTS user_roles (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
        role_code VARCHAR(20) NOT NULL REFERENCES roles(role_code) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, role_code)
      );

      CREATE TABLE IF NOT EXISTS centers (
        id SERIAL PRIMARY KEY,
        region VARCHAR(100),
        short_code VARCHAR(50) UNIQUE,
        full_name VARCHAR(255) NOT NULL,
        display_name VARCHAR(255),
        email VARCHAR(255),
        status VARCHAR(20) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE centers ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'Active';
      ALTER TABLE centers ADD COLUMN IF NOT EXISTS email VARCHAR(255);

      CREATE TABLE IF NOT EXISTS teaching_leaders (
        code VARCHAR(50) PRIMARY KEY,
        full_name VARCHAR(255) NOT NULL,
        role_code VARCHAR(20) REFERENCES roles(role_code),
        role_name VARCHAR(255),
        center VARCHAR(255),
        courses TEXT,
        area VARCHAR(100),
        status VARCHAR(20) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE teaching_leaders ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'Active';

      -- 3. Teacher Core Tables (Dữ liệu từ Google Sheet)
      CREATE TABLE IF NOT EXISTS teachers (
        code VARCHAR(50) PRIMARY KEY,
        "Full name" VARCHAR(255),
        "User name" VARCHAR(100),
        "Work email" VARCHAR(255),
        "Main centre" VARCHAR(255),
        "Status" VARCHAR(50) DEFAULT 'Active',
        "Course Line" VARCHAR(100),
        full_name VARCHAR(255),
        user_name VARCHAR(100),
        work_email VARCHAR(255),
        main_centre VARCHAR(255),
        course_line VARCHAR(100),
        status VARCHAR(50),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE teachers ADD COLUMN IF NOT EXISTS "Full name" VARCHAR(255);
      ALTER TABLE teachers ADD COLUMN IF NOT EXISTS "User name" VARCHAR(100);
      ALTER TABLE teachers ADD COLUMN IF NOT EXISTS "Work email" VARCHAR(255);
      ALTER TABLE teachers ADD COLUMN IF NOT EXISTS "Main centre" VARCHAR(255);
      ALTER TABLE teachers ADD COLUMN IF NOT EXISTS "Status" VARCHAR(50) DEFAULT 'Active';
      ALTER TABLE teachers ADD COLUMN IF NOT EXISTS "Course Line" VARCHAR(100);

      -- 4. Content & Training Tables
      CREATE TABLE IF NOT EXISTS communications (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        slug TEXT UNIQUE NOT NULL,
        description TEXT,
        content TEXT,
        featured_image TEXT,
        banner_image TEXT,
        post_type TEXT,
        audience TEXT,
        status TEXT DEFAULT 'draft',
        published_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        view_count INTEGER DEFAULT 0,
        like_count INTEGER DEFAULT 0,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS post_comments (
        id SERIAL PRIMARY KEY,
        post_id INTEGER REFERENCES communications(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_email TEXT,
        content TEXT NOT NULL,
        parent_id INTEGER REFERENCES post_comments(id) ON DELETE CASCADE,
        is_hidden BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS training_videos (
        id SERIAL PRIMARY KEY,
        title VARCHAR(500) NOT NULL,
        video_link VARCHAR(1000) NOT NULL,
        start_date DATE NOT NULL,
        duration_minutes INTEGER,
        view_count INTEGER DEFAULT 0,
        status VARCHAR(20) DEFAULT 'draft',
        description TEXT,
        thumbnail_url VARCHAR(1000),
        lesson_number INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS training_teacher_stats (
        id SERIAL PRIMARY KEY,
        teacher_code VARCHAR(50) NOT NULL UNIQUE,
        full_name VARCHAR(200) NOT NULL,
        username VARCHAR(100),
        work_email VARCHAR(200) NOT NULL,
        phone_number VARCHAR(20),
        status VARCHAR(50) DEFAULT 'Active',
        center VARCHAR(200),
        teaching_block VARCHAR(100),
        position VARCHAR(100),
        total_score DECIMAL(5, 2) DEFAULT 0.00,
        total_videos_assigned INTEGER DEFAULT 0,
        videos_completed INTEGER DEFAULT 0,
        avg_video_score DECIMAL(5, 2) DEFAULT 0.00,
        total_assignments_taken INTEGER DEFAULT 0,
        assignments_passed INTEGER DEFAULT 0,
        avg_assignment_score DECIMAL(5, 2) DEFAULT 0.00,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE training_teacher_stats ADD COLUMN IF NOT EXISTS total_videos_assigned INTEGER DEFAULT 0;
      ALTER TABLE training_teacher_stats ADD COLUMN IF NOT EXISTS videos_completed INTEGER DEFAULT 0;
      ALTER TABLE training_teacher_stats ADD COLUMN IF NOT EXISTS avg_video_score DECIMAL(5, 2) DEFAULT 0.00;
      ALTER TABLE training_teacher_stats ADD COLUMN IF NOT EXISTS total_assignments_taken INTEGER DEFAULT 0;
      ALTER TABLE training_teacher_stats ADD COLUMN IF NOT EXISTS assignments_passed INTEGER DEFAULT 0;
      ALTER TABLE training_teacher_stats ADD COLUMN IF NOT EXISTS avg_assignment_score DECIMAL(5, 2) DEFAULT 0.00;

      CREATE TABLE IF NOT EXISTS training_teacher_video_scores (
        id SERIAL PRIMARY KEY,
        teacher_code VARCHAR(50) NOT NULL REFERENCES training_teacher_stats(teacher_code) ON DELETE CASCADE,
        video_id INTEGER NOT NULL REFERENCES training_videos(id) ON DELETE CASCADE,
        score DECIMAL(5, 2) DEFAULT 0.00,
        completion_status VARCHAR(20) DEFAULT 'not_started',
        view_count INTEGER DEFAULT 0,
        first_viewed_at TIMESTAMP,
        completed_at TIMESTAMP,
        time_spent_seconds INTEGER DEFAULT 0,
        assigned_date DATE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT unique_teacher_video UNIQUE (teacher_code, video_id)
      );

      CREATE TABLE IF NOT EXISTS training_video_assignments (
        id SERIAL PRIMARY KEY,
        video_id INTEGER REFERENCES training_videos(id) ON DELETE CASCADE,
        assignment_title VARCHAR(500) NOT NULL,
        assignment_type VARCHAR(20) DEFAULT 'quiz',
        description TEXT,
        total_points DECIMAL(5, 2) DEFAULT 10.00,
        passing_score DECIMAL(5, 2) DEFAULT 7.00,
        time_limit_minutes INTEGER,
        max_attempts INTEGER DEFAULT 1,
        is_required BOOLEAN DEFAULT TRUE,
        due_date TIMESTAMP,
        status VARCHAR(20) DEFAULT 'published',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS training_assignment_submissions (
        id SERIAL PRIMARY KEY,
        teacher_code VARCHAR(50) NOT NULL,
        assignment_id INTEGER NOT NULL REFERENCES training_video_assignments(id) ON DELETE CASCADE,
        attempt_number INTEGER DEFAULT 1,
        score DECIMAL(5, 2) DEFAULT 0.00,
        total_points DECIMAL(5, 2),
        percentage DECIMAL(5, 2),
        is_passed BOOLEAN DEFAULT FALSE,
        status VARCHAR(20) DEFAULT 'in_progress',
        started_at TIMESTAMP,
        submitted_at TIMESTAMP,
        graded_at TIMESTAMP,
        time_spent_seconds INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT unique_teacher_assignment_attempt UNIQUE (teacher_code, assignment_id, attempt_number)
      );

      CREATE TABLE IF NOT EXISTS k12_documents (
        id SERIAL PRIMARY KEY,
        slug VARCHAR(400) NOT NULL UNIQUE,
        title VARCHAR(500) NOT NULL,
        relative_path VARCHAR(600) NOT NULL UNIQUE,
        content TEXT NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'draft',
        sort_order INTEGER NOT NULL DEFAULT 0,
        topic VARCHAR(255),
        excerpt TEXT,
        cover_image_url TEXT,
        type VARCHAR(20) NOT NULL DEFAULT 'article',
        section_id INTEGER,
        parent_id INTEGER,
        content_format VARCHAR(20) NOT NULL DEFAULT 'html',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS event_schedules (
        id UUID PRIMARY KEY,
        ten VARCHAR(500),
        chuyen_nganh VARCHAR(255),
        loai_su_kien VARCHAR(50),
        mau_dang_ky VARCHAR(30),
        bat_dau_luc TIMESTAMP,
        ket_thuc_luc TIMESTAMP,
        ghi_chu TEXT,
        metadata JSONB DEFAULT '{}'::jsonb,
        created_by VARCHAR(255),
        updated_by VARCHAR(255),
        tao_luc TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      -- Ensure VN column names exist for event_schedules
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS ten VARCHAR(500);
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS chuyen_nganh VARCHAR(255);
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS loai_su_kien VARCHAR(50);
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS mau_dang_ky VARCHAR(30);
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS bat_dau_luc TIMESTAMP;
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS ket_thuc_luc TIMESTAMP;
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS ghi_chu TEXT;
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS tao_luc TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

      -- 5. Chuyen Sau (Exam System) - Vietnamese Names
      CREATE TABLE IF NOT EXISTS chuyen_sau_monhoc (
        id SERIAL PRIMARY KEY,
        loai_ky_thi VARCHAR(50),
        ma_khoi VARCHAR(50),
        ma_mon VARCHAR(100),
        ten_mon VARCHAR(255),
        khoa_mon VARCHAR(100) UNIQUE,
        thoi_gian_thi_phut INTEGER,
        gio_bat_dau_thi TIMESTAMP,
        gio_ket_thuc_thi TIMESTAMP,
        che_do_chon_de VARCHAR(50) DEFAULT 'mac_dinh',
        dang_hoat_dong BOOLEAN DEFAULT true,
        exam_duration_minutes INTEGER,
        set_selection_mode VARCHAR(50),
        default_set_id INTEGER,
        metadata JSONB,
        display_order INTEGER,
        exam_type VARCHAR(50),
        tao_luc TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS chuyen_sau_bode (
        id SERIAL PRIMARY KEY,
        id_mon INTEGER REFERENCES chuyen_sau_monhoc(id) ON DELETE CASCADE,
        ma_de VARCHAR(100),
        ten_de VARCHAR(255),
        trang_thai VARCHAR(20) DEFAULT 'active',
        diem_dat DECIMAL(5,2),
        tong_diem DECIMAL(5,2),
        che_do_tinh_diem VARCHAR(50),
        trong_so_ngau_nhien INTEGER DEFAULT 1,
        tao_luc TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS chuyen_sau_cauhoi (
        id SERIAL PRIMARY KEY,
        loai_cau_hoi VARCHAR(50),
        noi_dung_cau_hoi TEXT,
        lua_chon_a TEXT,
        lua_chon_b TEXT,
        lua_chon_c TEXT,
        lua_chon_d TEXT,
        dap_an_dung TEXT,
        image_url TEXT,
        giai_thich TEXT,
        diem DECIMAL(5,2) DEFAULT 1.0,
        do_kho VARCHAR(20),
        tao_luc TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE chuyen_sau_cauhoi ADD COLUMN IF NOT EXISTS image_url TEXT;

      CREATE TABLE IF NOT EXISTS chuyen_sau_bode_cauhoi (
        id SERIAL PRIMARY KEY,
        id_de INTEGER REFERENCES chuyen_sau_bode(id) ON DELETE CASCADE,
        id_cau INTEGER REFERENCES chuyen_sau_cauhoi(id) ON DELETE CASCADE,
        thu_tu_hien_thi INTEGER,
        tao_luc TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(id_de, id_cau)
      );

      CREATE TABLE IF NOT EXISTS chuyen_sau_results (
        id SERIAL PRIMARY KEY,
        khu_vuc VARCHAR(100),
        ho_ten VARCHAR(255),
        dia_chi_email VARCHAR(255),
        co_so_lam_viec VARCHAR(255),
        ma_giao_vien VARCHAR(50),
        hinh_thuc VARCHAR(50),
        khoi_giang_day VARCHAR(50),
        thang_dk INTEGER,
        nam_dk INTEGER,
        dot INTEGER,
        thoi_gian_kiem_tra VARCHAR(100),
        cau_dung INTEGER,
        diem DECIMAL(5,2),
        email_giai_trinh VARCHAR(255),
        xu_ly_diem VARCHAR(50),
        id_su_kien UUID REFERENCES event_schedules(id),
        id_mon INTEGER REFERENCES chuyen_sau_monhoc(id),
        id_de_thi INTEGER REFERENCES chuyen_sau_bode(id),
        da_giai_thich BOOLEAN DEFAULT false,
        so_lan_giai_thich INTEGER DEFAULT 0,
        tong_diem_bi_tru DECIMAL(5,2),
        dang_ky_luc TIMESTAMP,
        tao_luc TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS chuyen_sau_bainop (
        id SERIAL PRIMARY KEY,
        id_ket_qua INTEGER REFERENCES chuyen_sau_results(id) ON DELETE CASCADE,
        id_de_thi INTEGER REFERENCES chuyen_sau_bode(id),
        trang_thai_nop VARCHAR(50),
        nop_luc TIMESTAMP,
        bat_dau_luc TIMESTAMP,
        thoi_gian_su_dung_giay INTEGER,
        diem_tho DECIMAL(5,2),
        diem_chuan_hoa DECIMAL(5,2),
        diem_tho_toi_da DECIMAL(5,2),
        phan_tram DECIMAL(5,2),
        trang_thai VARCHAR(50),
        ghi_chu_cham TEXT,
        han_cham_luc TIMESTAMP,
        cham_luc TIMESTAMP,
        assignment_id BIGINT,
        teacher_code VARCHAR(50),
        started_at TIMESTAMP,
        submitted_at TIMESTAMP,
        time_spent_seconds INTEGER,
        raw_score DECIMAL(5,2),
        percentage DECIMAL(5,2),
        is_passed BOOLEAN,
        status VARCHAR(50),
        tao_luc TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS chuyen_sau_bainop_traloi (
        id SERIAL PRIMARY KEY,
        id_bai_nop INTEGER REFERENCES chuyen_sau_bainop(id) ON DELETE CASCADE,
        id_cau INTEGER REFERENCES chuyen_sau_cauhoi(id),
        dap_an_chon TEXT,
        noi_dung_tra_loi TEXT,
        dung BOOLEAN,
        diem_duoc_trao DECIMAL(5,2),
        diem_dat_duoc DECIMAL(5,2),
        tra_loi_luc TIMESTAMP,
        submission_id BIGINT,
        question_id BIGINT,
        answer_text TEXT,
        is_correct BOOLEAN,
        points_earned DECIMAL(5,2),
        answered_at TIMESTAMP,
        tao_luc TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS chuyen_sau_chonde_thang (
        id SERIAL PRIMARY KEY,
        id_mon INTEGER REFERENCES chuyen_sau_monhoc(id) ON DELETE CASCADE,
        nam INTEGER,
        thang INTEGER,
        id_de INTEGER REFERENCES chuyen_sau_bode(id),
        che_do_chon VARCHAR(50),
        tao_luc TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        cap_nhat_luc TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_chonde_thang UNIQUE (id_mon, nam, thang)
      );

      CREATE TABLE IF NOT EXISTS chuyen_sau_giaitrinh (
        id SERIAL PRIMARY KEY,
        id_ket_qua INTEGER REFERENCES chuyen_sau_results(id) ON DELETE CASCADE,
        loai_giai_thich VARCHAR(50),
        noi_dung_giai_thich TEXT,
        html_giai_thich TEXT,
        tru_diem DECIMAL(5,2),
        xu_ly_giai_trinh VARCHAR(50),
        tao_luc TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- 6. English tables for API compatibility
      CREATE TABLE IF NOT EXISTS exam_subject_catalog (
        id SERIAL PRIMARY KEY,
        exam_type VARCHAR(50),
        block_code VARCHAR(50),
        subject_code VARCHAR(100),
        subject_name VARCHAR(255),
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS exam_sets (
        id SERIAL PRIMARY KEY,
        subject_id INTEGER REFERENCES exam_subject_catalog(id),
        set_code VARCHAR(100),
        set_name VARCHAR(255),
        duration_minutes INTEGER,
        total_points DECIMAL(5,2),
        passing_score DECIMAL(5,2),
        status VARCHAR(20) DEFAULT 'active',
        valid_from TIMESTAMP,
        valid_to TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS exam_set_questions (
        id SERIAL PRIMARY KEY,
        set_id INTEGER REFERENCES exam_sets(id) ON DELETE CASCADE,
        question_text TEXT,
        question_type VARCHAR(50),
        options JSONB,
        correct_answer TEXT,
        explanation TEXT,
        points DECIMAL(5,2) DEFAULT 1.0,
        order_number INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS exam_registrations (
        id SERIAL PRIMARY KEY,
        teacher_code VARCHAR(50),
        exam_type VARCHAR(50),
        registration_type VARCHAR(50),
        block_code VARCHAR(50),
        subject_code VARCHAR(100),
        center_code VARCHAR(255),
        scheduled_at TIMESTAMP,
        source_form VARCHAR(50),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS teacher_exam_assignments (
        id SERIAL PRIMARY KEY,
        registration_id INTEGER REFERENCES exam_registrations(id) ON DELETE CASCADE,
        teacher_code VARCHAR(50),
        exam_type VARCHAR(50),
        registration_type VARCHAR(50),
        block_code VARCHAR(50),
        subject_code VARCHAR(100),
        selected_set_id INTEGER REFERENCES exam_sets(id),
        open_at TIMESTAMP,
        close_at TIMESTAMP,
        assignment_status VARCHAR(50) DEFAULT 'assigned',
        score DECIMAL(5,2),
        score_status VARCHAR(20) DEFAULT 'null',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(registration_id)
      );

      CREATE TABLE IF NOT EXISTS teacher_exam_submissions (
        id SERIAL PRIMARY KEY,
        assignment_id INTEGER REFERENCES teacher_exam_assignments(id) ON DELETE CASCADE,
        teacher_code VARCHAR(50),
        started_at TIMESTAMP,
        submitted_at TIMESTAMP,
        time_spent_seconds INTEGER DEFAULT 0,
        raw_score DECIMAL(5,2),
        percentage DECIMAL(5,2),
        is_passed BOOLEAN,
        status VARCHAR(20) DEFAULT 'in_progress',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(assignment_id)
      );

      CREATE TABLE IF NOT EXISTS teacher_exam_answers (
        id SERIAL PRIMARY KEY,
        submission_id INTEGER REFERENCES teacher_exam_submissions(id) ON DELETE CASCADE,
        question_id INTEGER REFERENCES exam_set_questions(id),
        answer_text TEXT,
        is_correct BOOLEAN,
        points_earned DECIMAL(5,2) DEFAULT 0,
        answered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(submission_id, question_id)
      );

      CREATE TABLE IF NOT EXISTS exam_explanations (
        id SERIAL PRIMARY KEY,
        assignment_id INTEGER REFERENCES teacher_exam_assignments(id) ON DELETE CASCADE,
        teacher_code VARCHAR(50),
        teacher_name VARCHAR(255),
        teacher_email VARCHAR(255),
        center_code VARCHAR(255),
        subject_code VARCHAR(100),
        test_date DATE,
        reason TEXT,
        status VARCHAR(50) DEFAULT 'pending',
        admin_note TEXT,
        admin_email VARCHAR(255),
        admin_name VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(assignment_id)
      );

      -- 7. Salary Deals & HR Tables
      CREATE TABLE IF NOT EXISTS salary_deals (
        id SERIAL PRIMARY KEY,
        deal_type VARCHAR(20) NOT NULL,
        submitter_email VARCHAR(255) NOT NULL,
        submitter_name VARCHAR(255) NOT NULL,
        teacher_name VARCHAR(255) NOT NULL,
        teacher_codename VARCHAR(100),
        teacher_email VARCHAR(255),
        class_code VARCHAR(100),
        bonus_amount INTEGER,
        bonus_reason TEXT,
        deal_salary_amount INTEGER,
        teacher_experience TEXT,
        teacher_certificates TEXT,
        current_rate VARCHAR(10),
        new_rate VARCHAR(10),
        status VARCHAR(30) DEFAULT 'pending',
        tegl_note TEXT,
        tegl_email VARCHAR(255),
        tegl_name VARCHAR(255),
        tegl_decided_at TIMESTAMP,
        admin_note TEXT,
        admin_email VARCHAR(255),
        admin_name VARCHAR(255),
        admin_decided_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_salary_deals_type ON salary_deals(deal_type);
      CREATE INDEX IF NOT EXISTS idx_salary_deals_status ON salary_deals(status);
      CREATE INDEX IF NOT EXISTS idx_salary_deals_submitter ON salary_deals(submitter_email);
      CREATE INDEX IF NOT EXISTS idx_salary_deals_created ON salary_deals(created_at DESC);

      -- Grant super_admin permission for admin deal-luong page
      INSERT INTO app_permissions (user_id, route_path, can_access)
      SELECT u.id, '/admin/deal-luong', true
      FROM app_users u
      WHERE u.role = 'super_admin'
      ON CONFLICT (user_id, route_path) DO NOTHING;

      -- Grant role-based permissions
      INSERT INTO role_permissions (role_code, route_path)
      VALUES ('AD', '/admin/deal-luong')
      ON CONFLICT DO NOTHING;


      -- Only AD and super_admin can access /admin/deal-luong
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V33: Make video_id nullable in training_video_assignments
  // ═══════════════════════════════════════════════════════
  {
    name: 'V33_make_video_id_nullable',
    version: 33,
    sql: `
      ALTER TABLE training_video_assignments ALTER COLUMN video_id DROP NOT NULL;
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V34: Fix view counts for training videos
  // ═══════════════════════════════════════════════════════
  {
    name: 'V34_fix_view_counts',
    version: 34,
    sql: `
      UPDATE training_teacher_video_scores
      SET view_count = 1
      WHERE view_count IS NULL OR view_count = 0;
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V35: HR Candidate GEN Assignment Management
  // ═══════════════════════════════════════════════════════
  {
    name: 'V35_hr_candidate_gen_assignment',
    version: 35,
    sql: `
      CREATE TABLE IF NOT EXISTS hr_candidate_gen_assignments (
        id SERIAL PRIMARY KEY,
        candidate_key VARCHAR(64) NOT NULL UNIQUE,
        candidate_fingerprint TEXT NOT NULL,
        candidate_name VARCHAR(255),
        candidate_email VARCHAR(255),
        candidate_phone VARCHAR(50),
        assigned_gen VARCHAR(100) NOT NULL,
        assigned_by_email VARCHAR(255) NOT NULL,
        assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- 8. Triggers for updated_at
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_roles_updated_at') THEN
          CREATE TRIGGER trg_roles_updated_at BEFORE UPDATE ON roles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_app_users_updated_at') THEN
          CREATE TRIGGER trg_app_users_updated_at BEFORE UPDATE ON app_users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_centers_updated_at') THEN
          CREATE TRIGGER trg_centers_updated_at BEFORE UPDATE ON centers FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_teaching_leaders_updated_at') THEN
          CREATE TRIGGER trg_teaching_leaders_updated_at BEFORE UPDATE ON teaching_leaders FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_teachers_updated_at') THEN
          CREATE TRIGGER trg_teachers_updated_at BEFORE UPDATE ON teachers FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_communications_updated_at') THEN
          CREATE TRIGGER trg_communications_updated_at BEFORE UPDATE ON communications FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_training_videos_updated_at') THEN
          CREATE TRIGGER trg_training_videos_updated_at BEFORE UPDATE ON training_videos FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_training_teacher_stats_updated_at') THEN
          CREATE TRIGGER trg_training_teacher_stats_updated_at BEFORE UPDATE ON training_teacher_stats FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
        END IF;
      END $$;

      -- 9. Seed super admin
      INSERT INTO app_users (email, username, password_hash, display_name, role, created_by)
      VALUES (
        'hoteaching@mindx.com.vn',
        'hoteaching',
        '$2b$10$wveSDVP2lAmmUVyNuG9foO5olJu.Scj/6Y5c29haEd2aw1SDTYyoG',
        'HO Teaching',
        'super_admin',
        'system'
      )
      ON CONFLICT (email) DO NOTHING;

      -- Seed default roles
      INSERT INTO roles (role_code, role_name, department) VALUES
        ('AD', 'Admin', 'HO'),
        ('TM', 'Teaching Manager', 'HO'),
        ('TC', 'Teaching Coordinator', 'Center'),
        ('TE', 'Teaching Executive', 'Center'),
        ('LEAD', 'Leader', 'Center')
      ON CONFLICT (role_code) DO NOTHING;
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V42: K12 docs content management (draft + published)
  // ═══════════════════════════════════════════════════════
  {
    name: 'V42_k12_docs_management',
    version: 42,
    sql: `
      CREATE TABLE IF NOT EXISTS k12_documents (
        id SERIAL PRIMARY KEY,
        slug VARCHAR(400) NOT NULL UNIQUE,
        title VARCHAR(500) NOT NULL,
        relative_path VARCHAR(600) NOT NULL UNIQUE,
        content TEXT NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'draft'
          CHECK (status IN ('draft', 'published')),
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_by_email VARCHAR(255),
        updated_by_email VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_k12_documents_status ON k12_documents(status);
      CREATE INDEX IF NOT EXISTS idx_k12_documents_sort_order ON k12_documents(sort_order);

      DROP TRIGGER IF EXISTS trg_k12_documents_updated_at ON k12_documents;
      CREATE TRIGGER trg_k12_documents_updated_at
      BEFORE UPDATE ON k12_documents
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();

      INSERT INTO app_permissions (user_id, route_path, can_access)
      SELECT u.id, '/admin/page2/manage', true
      FROM app_users u
      WHERE u.role = 'super_admin'
      ON CONFLICT (user_id, route_path) DO NOTHING;
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V43: K12 docs article metadata (topic, excerpt, cover)
  // ═══════════════════════════════════════════════════════
  {
    name: 'V43_k12_docs_article_fields',
    version: 43,
    sql: `
      ALTER TABLE k12_documents
      ADD COLUMN IF NOT EXISTS topic VARCHAR(255),
      ADD COLUMN IF NOT EXISTS excerpt TEXT,
      ADD COLUMN IF NOT EXISTS cover_image_url TEXT;

      CREATE INDEX IF NOT EXISTS idx_k12_documents_topic ON k12_documents(topic);
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V44: K12 CMS hierarchy (section + parent tree)
  // ═══════════════════════════════════════════════════════
  {
    name: 'V44_k12_docs_cms_hierarchy',
    version: 44,
    sql: `
      ALTER TABLE k12_documents
      ADD COLUMN IF NOT EXISTS type VARCHAR(20) NOT NULL DEFAULT 'article',
      ADD COLUMN IF NOT EXISTS section_id INTEGER,
      ADD COLUMN IF NOT EXISTS parent_id INTEGER,
      ADD COLUMN IF NOT EXISTS content_format VARCHAR(20) NOT NULL DEFAULT 'html';

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM information_schema.table_constraints
          WHERE constraint_name = 'k12_documents_type_check'
        ) THEN
          ALTER TABLE k12_documents
          ADD CONSTRAINT k12_documents_type_check CHECK (type IN ('section', 'article'));
        END IF;

        IF NOT EXISTS (
          SELECT 1
          FROM information_schema.table_constraints
          WHERE constraint_name = 'k12_documents_content_format_check'
        ) THEN
          ALTER TABLE k12_documents
          ADD CONSTRAINT k12_documents_content_format_check CHECK (content_format IN ('html', 'json'));
        END IF;
      END $$;

      CREATE INDEX IF NOT EXISTS idx_k12_documents_type ON k12_documents(type);
      CREATE INDEX IF NOT EXISTS idx_k12_documents_section_id ON k12_documents(section_id);
      CREATE INDEX IF NOT EXISTS idx_k12_documents_parent_id ON k12_documents(parent_id);

      DO $$
      DECLARE
        root_section_id INTEGER;
      BEGIN
        INSERT INTO k12_documents (
          slug, title, relative_path, content, topic, excerpt, cover_image_url, type, status, sort_order, created_by_email, updated_by_email
        )
        SELECT
          'quy-trinh-quy-dinh-danh-cho-giao-vien',
          'Quy Trình, Quy Định K12 Teaching',
          'quy-trinh-quy-dinh-danh-cho-giao-vien/index.md',
          '',
          'Quy Trình, Quy Định K12 Teaching',
          'Tất cả quy trình, quy định và tài liệu K12 Teaching.',
          NULL,
          'section',
          'published',
          0,
          'system',
          'system'
        WHERE NOT EXISTS (
          SELECT 1 FROM k12_documents WHERE slug = 'quy-trinh-quy-dinh-danh-cho-giao-vien' AND type = 'section'
        );

        SELECT id INTO root_section_id
        FROM k12_documents
        WHERE slug = 'quy-trinh-quy-dinh-danh-cho-giao-vien' AND type = 'section'
        LIMIT 1;

        IF root_section_id IS NOT NULL THEN
          UPDATE k12_documents
          SET section_id = root_section_id
          WHERE type = 'article' AND section_id IS NULL;
        END IF;
      END $$;
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V45: K12 publish snapshots (lịch sử phát hành gần nhất)
  // ═══════════════════════════════════════════════════════
  {
    name: 'V45_k12_publish_snapshots',
    version: 45,
    sql: `
      CREATE TABLE IF NOT EXISTS k12_publish_snapshots (
        id SERIAL PRIMARY KEY,
        snapshot_data JSONB NOT NULL,
        document_count INTEGER NOT NULL DEFAULT 0,
        created_by_email VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_hr_gen_assignment_history_candidate
        ON hr_candidate_gen_assignment_history(candidate_key);
      CREATE INDEX IF NOT EXISTS idx_hr_gen_assignment_history_created
        ON hr_candidate_gen_assignment_history(created_at DESC);

      -- Super admin gets access to the HR candidate management screen.
      INSERT INTO app_permissions (user_id, route_path, can_access)
      SELECT u.id, '/admin/hr-candidates', true
      FROM app_users u
      WHERE u.role = 'super_admin'
      ON CONFLICT (user_id, route_path) DO NOTHING;

      -- Grant role-based access for Admin and HR if those roles exist in DB.
      DO $$
      BEGIN
        IF to_regclass('public.roles') IS NOT NULL AND to_regclass('public.role_permissions') IS NOT NULL THEN
          INSERT INTO role_permissions (role_code, route_path)
          SELECT r.role_code, '/admin/hr-candidates'
          FROM roles r
          WHERE r.role_code IN ('AD', 'HR')
          ON CONFLICT DO NOTHING;
        END IF;
      END $$;
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V36: HR GEN catalog for planner page
  // ═══════════════════════════════════════════════════════
  {
    name: 'V36_hr_gen_catalog',
    version: 36,
    sql: `
        CREATE TABLE IF NOT EXISTS hr_gen_catalog (
          id SERIAL PRIMARY KEY,
          gen_name VARCHAR(100) NOT NULL UNIQUE,
          source VARCHAR(30) NOT NULL DEFAULT 'manual',
          created_by_email VARCHAR(255),
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          metadata JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_hr_gen_catalog_active
          ON hr_gen_catalog(is_active, gen_name);

        DROP TRIGGER IF EXISTS trg_hr_gen_catalog_updated_at ON hr_gen_catalog;
        CREATE TRIGGER trg_hr_gen_catalog_updated_at
        BEFORE UPDATE ON hr_gen_catalog
        FOR EACH ROW
        EXECUTE FUNCTION update_updated_at_column();

        INSERT INTO app_permissions (user_id, route_path, can_access)
        SELECT u.id, '/admin/hr-candidates/gen-planner', true
        FROM app_users u
        WHERE u.role = 'super_admin'
        ON CONFLICT (user_id, route_path) DO NOTHING;

        DO $$
        BEGIN
          IF to_regclass('public.roles') IS NOT NULL AND to_regclass('public.role_permissions') IS NOT NULL THEN
            INSERT INTO role_permissions (role_code, route_path)
            SELECT r.role_code, '/admin/hr-candidates/gen-planner'
            FROM roles r
            WHERE r.role_code IN ('AD', 'HR')
            ON CONFLICT DO NOTHING;
          END IF;
        END $$;
      `,
  },

  // ═══════════════════════════════════════════════════════
  // V37: Group mapping for split training videos
  // ═══════════════════════════════════════════════════════
  {
    name: 'V37_training_videos_groups',
    version: 37,
    sql: `
      CREATE TABLE IF NOT EXISTS training_videos_groups (
        id SERIAL PRIMARY KEY,
        id_group_video VARCHAR(100) NOT NULL,
        id_video INTEGER NOT NULL REFERENCES training_videos(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(id_group_video, id_video)
      );

      CREATE INDEX IF NOT EXISTS idx_training_videos_groups_group
        ON training_videos_groups(id_group_video);

      CREATE INDEX IF NOT EXISTS idx_training_videos_groups_video
        ON training_videos_groups(id_video);
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V38: Metadata columns for grouping split videos in training_videos
  // ═══════════════════════════════════════════════════════
  {
    name: 'V38_training_videos_split_columns',
    version: 38,
    sql: `
      ALTER TABLE training_videos
      ADD COLUMN IF NOT EXISTS video_group_id VARCHAR(100),
      ADD COLUMN IF NOT EXISTS chunk_index INTEGER,
      ADD COLUMN IF NOT EXISTS chunk_total INTEGER,
      ADD COLUMN IF NOT EXISTS original_filename VARCHAR(500),
      ADD COLUMN IF NOT EXISTS original_size_bytes BIGINT;

      CREATE INDEX IF NOT EXISTS idx_training_videos_group_id
        ON training_videos(video_group_id);

      CREATE INDEX IF NOT EXISTS idx_training_videos_group_chunk
        ON training_videos(video_group_id, chunk_index);
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V39: Unified stream URL for split training videos
  // ═══════════════════════════════════════════════════════
  {
    name: 'V39_training_videos_unified_stream_url',
    version: 39,
    sql: `
      ALTER TABLE training_videos
      ADD COLUMN IF NOT EXISTS unified_stream_url TEXT;

      CREATE INDEX IF NOT EXISTS idx_training_videos_unified_stream
        ON training_videos(video_group_id)
        WHERE unified_stream_url IS NOT NULL;
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V40: Add exact duration in seconds for accurate playback tracking
  // ═══════════════════════════════════════════════════════
  {
    name: 'V40_training_videos_duration_seconds',
    version: 40,
    sql: `
      ALTER TABLE training_videos
      ADD COLUMN IF NOT EXISTS duration_seconds NUMERIC;
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V41: truyenthong_comments.hidden (admin ẩn bình luận)
  // Trước đây chỉ có trong scripts/add_hidden_column — thiếu migration → PATCH lỗi / UI optimistic lệch DB
  // ═══════════════════════════════════════════════════════
  {
    name: 'V41_truyenthong_comments_hidden',
    version: 41,
    sql: `
      ALTER TABLE truyenthong_comments
      ADD COLUMN IF NOT EXISTS hidden BOOLEAN DEFAULT FALSE;

      CREATE INDEX IF NOT EXISTS idx_comments_hidden ON truyenthong_comments(hidden);
    `,
  },
  {
    name: 'V42_drop_assignment_unused_columns',
    version: 42,
    sql: `
      ALTER TABLE training_video_assignments
        DROP COLUMN IF EXISTS total_points,
        DROP COLUMN IF EXISTS passing_score,
        DROP COLUMN IF EXISTS time_limit_minutes,
        DROP COLUMN IF EXISTS max_attempts,
        DROP COLUMN IF EXISTS is_required,
        DROP COLUMN IF EXISTS due_date,
        DROP COLUMN IF EXISTS status;
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V46: Add thumbnail_position to communications
  // ═══════════════════════════════════════════════════════
  {
    name: 'V46_communications_thumbnail_position',
    version: 46,
    sql: `
      ALTER TABLE communications
        ADD COLUMN IF NOT EXISTS thumbnail_position VARCHAR(20) DEFAULT '50% 50%';
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V47: Server-side time tracking — last_heartbeat_at
  // Server tự tính thời gian xem thực tế, không tin client
  // ═══════════════════════════════════════════════════════
  {
    name: 'V47_training_progress_heartbeat',
    version: 47,
    sql: `
      ALTER TABLE training_teacher_video_scores
        ADD COLUMN IF NOT EXISTS last_heartbeat_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS server_time_seconds INTEGER DEFAULT 0;

      UPDATE training_teacher_video_scores
        SET server_time_seconds = COALESCE(time_spent_seconds, 0)
        WHERE server_time_seconds = 0 AND time_spent_seconds > 0;
    `,
  },
  {
    name: 'V46_chuyen_sau_unique_indexes',
    version: 46,
    sql: `
      -- Đảm bảo UNIQUE index trên chuyen_sau_bode.ma_de để ON CONFLICT (ma_de) hoạt động.
      -- Trước khi tạo index, xoá duplicate (giữ bản ghi mới nhất theo id).
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_indexes
          WHERE tablename = 'chuyen_sau_bode' AND indexname = 'idx_bode_ma_de_uq'
        ) THEN
          DELETE FROM chuyen_sau_bode
          WHERE id NOT IN (
            SELECT MAX(id) FROM chuyen_sau_bode WHERE ma_de IS NOT NULL GROUP BY ma_de
          )
          AND ma_de IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM chuyen_sau_bode b2
            WHERE b2.ma_de = chuyen_sau_bode.ma_de AND b2.id <> chuyen_sau_bode.id
          );
          CREATE UNIQUE INDEX idx_bode_ma_de_uq ON chuyen_sau_bode (ma_de)
          WHERE ma_de IS NOT NULL;
        END IF;
      END $$;

      -- Đảm bảo UNIQUE index trên chuyen_sau_monhoc.ma_mon để ON CONFLICT (ma_mon) hoạt động.
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_indexes
          WHERE tablename = 'chuyen_sau_monhoc' AND indexname = 'idx_monhoc_ma_mon_uq'
        ) THEN
          DELETE FROM chuyen_sau_monhoc
          WHERE id NOT IN (
            SELECT MAX(id) FROM chuyen_sau_monhoc WHERE ma_mon IS NOT NULL GROUP BY ma_mon
          )
          AND ma_mon IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM chuyen_sau_monhoc m2
            WHERE m2.ma_mon = chuyen_sau_monhoc.ma_mon AND m2.id <> chuyen_sau_monhoc.id
          );
          CREATE UNIQUE INDEX idx_monhoc_ma_mon_uq ON chuyen_sau_monhoc (ma_mon)
          WHERE ma_mon IS NOT NULL;
        END IF;
      END $$;
    `,
  },
  {
    name: 'V47_process_block_split',
    version: 47,
    sql: `
      -- Chuẩn hóa 3 môn Quy trình & Kỹ năng trải nghiệm thành 3 block riêng để map đề theo id_mon rõ ràng.
      UPDATE chuyen_sau_monhoc
      SET ma_khoi = 'PROCESS-ART',
          loai_ky_thi = 'experience'
      WHERE ma_khoi = 'PROCESS'
        AND (
          lower(COALESCE(ma_mon, '')) LIKE '%[art]%'
          OR lower(COALESCE(ten_mon, '')) LIKE '%[art]%'
          OR lower(COALESCE(ma_mon, '')) LIKE '%my thuat%'
          OR lower(COALESCE(ten_mon, '')) LIKE '%my thuat%'
        );

      UPDATE chuyen_sau_monhoc
      SET ma_khoi = 'PROCESS-COD',
          loai_ky_thi = 'experience'
      WHERE ma_khoi = 'PROCESS'
        AND (
          lower(COALESCE(ma_mon, '')) LIKE '%[coding]%'
          OR lower(COALESCE(ten_mon, '')) LIKE '%[coding]%'
          OR lower(COALESCE(ma_mon, '')) LIKE '%code%'
          OR lower(COALESCE(ten_mon, '')) LIKE '%code%'
        );

      UPDATE chuyen_sau_monhoc
      SET ma_khoi = 'PROCESS-ROB',
          loai_ky_thi = 'experience'
      WHERE ma_khoi = 'PROCESS'
        AND (
          lower(COALESCE(ma_mon, '')) LIKE '%[robotics]%'
          OR lower(COALESCE(ten_mon, '')) LIKE '%[robotics]%'
          OR lower(COALESCE(ma_mon, '')) LIKE '%robot%'
          OR lower(COALESCE(ten_mon, '')) LIKE '%robot%'
        );
    `,
  },
  {
    name: 'V48_feedback_tickets',
    version: 48,
    sql: `
      CREATE TABLE IF NOT EXISTS feedback_tickets (
        id SERIAL PRIMARY KEY,
        user_email VARCHAR(255) NOT NULL,
        user_name VARCHAR(255),
        user_code VARCHAR(100),
        content TEXT NOT NULL,
        suggestion TEXT,
        image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
        status VARCHAR(20) NOT NULL DEFAULT 'new'
          CHECK (status IN ('new', 'in_progress', 'done')),
        admin_note TEXT,
        resolved_by_email VARCHAR(255),
        resolved_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_feedback_tickets_status ON feedback_tickets(status);
      CREATE INDEX IF NOT EXISTS idx_feedback_tickets_user_email ON feedback_tickets(user_email);
      CREATE INDEX IF NOT EXISTS idx_feedback_tickets_created_at ON feedback_tickets(created_at DESC);

      DROP TRIGGER IF EXISTS trg_feedback_tickets_updated_at ON feedback_tickets;
      CREATE TRIGGER trg_feedback_tickets_updated_at
      BEFORE UPDATE ON feedback_tickets
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V49_feedback_screen_path',
    version: 49,
    sql: `
      ALTER TABLE feedback_tickets
      ADD COLUMN IF NOT EXISTS screen_path VARCHAR(500);

      CREATE INDEX IF NOT EXISTS idx_feedback_tickets_screen_path ON feedback_tickets(screen_path);
    `,
  },
  {
    name: 'V50_feedback_admin_reply',
    version: 50,
    sql: `
      ALTER TABLE feedback_tickets
      ADD COLUMN IF NOT EXISTS admin_reply TEXT,
      ADD COLUMN IF NOT EXISTS admin_image_urls JSONB NOT NULL DEFAULT '[]'::jsonb;
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V51: Center-based access control for managers
  // Mapping manager email → centers được phân công
  // ═══════════════════════════════════════════════════════
  {
    name: 'V51_manager_centers',
    version: 51,
    sql: `
      CREATE TABLE IF NOT EXISTS manager_centers (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
        center_id INTEGER NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
        assigned_by_email VARCHAR(255),
        assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, center_id)
      );

      CREATE INDEX IF NOT EXISTS idx_manager_centers_user_id ON manager_centers(user_id);
      CREATE INDEX IF NOT EXISTS idx_manager_centers_center_id ON manager_centers(center_id);

      DROP TRIGGER IF EXISTS trg_manager_centers_updated_at ON manager_centers;
      CREATE TRIGGER trg_manager_centers_updated_at
      BEFORE UPDATE ON manager_centers
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V48: Add user_name + reaction to communication_likes
  // ═══════════════════════════════════════════════════════
  {
    name: 'V48_communication_likes_user_name_reaction',
    version: 48,
    sql: `
      ALTER TABLE communication_likes
        ADD COLUMN IF NOT EXISTS reaction VARCHAR(20) DEFAULT 'like',
        ADD COLUMN IF NOT EXISTS user_name VARCHAR(255);
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V49: Add birthday columns to teachers
  // ═══════════════════════════════════════════════════════
  {
    name: 'V49_teachers_birthday',
    version: 49,
    sql: `
      ALTER TABLE teachers
        ADD COLUMN IF NOT EXISTS birthday VARCHAR(10),
        ADD COLUMN IF NOT EXISTS birth_day INTEGER,
        ADD COLUMN IF NOT EXISTS birth_month INTEGER;
    `,
  },

  {
    name: 'V52_chuyen_sau_results_lich_thi_dk',
    version: 52,
    sql: `
      ALTER TABLE chuyen_sau_results
        ADD COLUMN IF NOT EXISTS lich_thi_dk TIMESTAMP;
    `,
  },
  {
    name: 'V53_teaching_leaders_areas',
    version: 53,
    sql: `
      ALTER TABLE teaching_leaders
        ADD COLUMN IF NOT EXISTS areas JSONB NOT NULL DEFAULT '[]'::jsonb;

      UPDATE teaching_leaders
      SET areas = jsonb_build_array(trim(area))
      WHERE trim(area) IS NOT NULL
        AND trim(area) <> ''
        AND jsonb_array_length(COALESCE(areas, '[]'::jsonb)) = 0;
    `,
  },
  {
    name: 'V54_teaching_leaders_timestamps',
    version: 54,
    sql: `
      -- Bảng cũ có thể thiếu updated_at nhưng vẫn có trigger -> lỗi "record new has no field updated_at"
      ALTER TABLE teaching_leaders
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
      ALTER TABLE teaching_leaders
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

      DROP TRIGGER IF EXISTS trg_teaching_leaders_updated_at ON teaching_leaders;
      CREATE TRIGGER trg_teaching_leaders_updated_at
        BEFORE UPDATE ON teaching_leaders
        FOR EACH ROW
        EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V63_dangky_lich_lam',
    version: 63,
    sql: `
      CREATE TABLE IF NOT EXISTS dangky_lich_lam (
        id SERIAL PRIMARY KEY,
        ma_gv VARCHAR(100) NOT NULL,
        ngay DATE NOT NULL,
        gio_bat_dau TIME NOT NULL,
        gio_ket_thuc TIME NOT NULL,
        co_so_uu_tien TEXT[] DEFAULT '{}',
        linh_hoat BOOLEAN DEFAULT FALSE,
        lap_lai_tu_ngay DATE,
        lap_lai_den_ngay DATE,
        kieu_lap VARCHAR(10) DEFAULT 'tuan',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_dangky_lich_lam_ma_gv ON dangky_lich_lam(ma_gv);
      CREATE INDEX IF NOT EXISTS idx_dangky_lich_lam_ngay ON dangky_lich_lam(ngay);
      -- Không unique (ma_gv, ngay) vì 1 ngày có thể có nhiều slot giờ
    `,
  },
  {
    name: 'V64_dangky_lich_lam_drop_unique',
    version: 64,
    sql: `
      DROP INDEX IF EXISTS idx_dangky_lich_lam_ma_gv_ngay;
    `,
  },
  {
    name: 'V65_teaching_leaders_email',
    version: 65,
    sql: `
      ALTER TABLE teaching_leaders
        ADD COLUMN IF NOT EXISTS email VARCHAR(255);
    `,
  },
  {
    name: 'V66_hr_onboarding_training',
    version: 66,
    sql: `
      -- Bảng ứng viên đào tạo đầu vào
      CREATE TABLE IF NOT EXISTS hr_candidates (
        id                SERIAL PRIMARY KEY,
        full_name         VARCHAR(255) NOT NULL,
        email             VARCHAR(255) NOT NULL,
        phone             VARCHAR(50),
        region_code       VARCHAR(10),
        desired_campus    VARCHAR(255),
        work_block        VARCHAR(100),
        subject_code      VARCHAR(100),
        gen_id            INTEGER REFERENCES hr_gen_catalog(id) ON DELETE SET NULL,
        status            VARCHAR(20) NOT NULL DEFAULT 'new'
                          CHECK (status IN ('new', 'in_training', 'passed', 'failed', 'dropped')),
        source            VARCHAR(20) NOT NULL DEFAULT 'manual'
                          CHECK (source IN ('manual', 'csv')),
        created_by_email  VARCHAR(255) NOT NULL,
        updated_by_email  VARCHAR(255),
        created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_hr_candidates_email_gen UNIQUE (email, gen_id)
      );
      CREATE INDEX IF NOT EXISTS idx_hr_candidates_gen_id ON hr_candidates(gen_id);
      CREATE INDEX IF NOT EXISTS idx_hr_candidates_status ON hr_candidates(status);
      CREATE INDEX IF NOT EXISTS idx_hr_candidates_email ON hr_candidates(email);

      -- Bảng buổi training (tối đa 4 buổi/GEN)
      CREATE TABLE IF NOT EXISTS hr_training_sessions (
        id                SERIAL PRIMARY KEY,
        gen_id            INTEGER NOT NULL REFERENCES hr_gen_catalog(id) ON DELETE CASCADE,
        session_number    INTEGER NOT NULL CHECK (session_number BETWEEN 1 AND 4),
        title             VARCHAR(500) NOT NULL,
        session_date      DATE,
        video_id          INTEGER REFERENCES training_videos(id) ON DELETE SET NULL,
        created_by_email  VARCHAR(255) NOT NULL,
        created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_hr_training_sessions_gen_session UNIQUE (gen_id, session_number)
      );
      CREATE INDEX IF NOT EXISTS idx_hr_training_sessions_gen_id ON hr_training_sessions(gen_id);

      -- Bảng điểm danh + điểm kiểm tra từng buổi
      CREATE TABLE IF NOT EXISTS hr_candidate_training_records (
        id                SERIAL PRIMARY KEY,
        candidate_id      INTEGER NOT NULL REFERENCES hr_candidates(id) ON DELETE CASCADE,
        session_id        INTEGER NOT NULL REFERENCES hr_training_sessions(id) ON DELETE CASCADE,
        attendance        BOOLEAN NOT NULL DEFAULT FALSE,
        score             DECIMAL(4,2) CHECK (score >= 0 AND score <= 10),
        recorded_by_email VARCHAR(255) NOT NULL,
        created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_hr_training_record UNIQUE (candidate_id, session_id)
      );
      CREATE INDEX IF NOT EXISTS idx_hr_training_records_candidate ON hr_candidate_training_records(candidate_id);
      CREATE INDEX IF NOT EXISTS idx_hr_training_records_session ON hr_candidate_training_records(session_id);

      -- Thêm cột source vào teachers để ghi nhận nguồn gốc
      ALTER TABLE teachers ADD COLUMN IF NOT EXISTS source VARCHAR(50);

      -- Triggers updated_at
      DROP TRIGGER IF EXISTS trg_hr_candidates_updated_at ON hr_candidates;
      CREATE TRIGGER trg_hr_candidates_updated_at
        BEFORE UPDATE ON hr_candidates
        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

      DROP TRIGGER IF EXISTS trg_hr_training_sessions_updated_at ON hr_training_sessions;
      CREATE TRIGGER trg_hr_training_sessions_updated_at
        BEFORE UPDATE ON hr_training_sessions
        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

      DROP TRIGGER IF EXISTS trg_hr_candidate_training_records_updated_at ON hr_candidate_training_records;
      CREATE TRIGGER trg_hr_candidate_training_records_updated_at
        BEFORE UPDATE ON hr_candidate_training_records
        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

      -- Permissions cho route /admin/hr-onboarding
      INSERT INTO app_permissions (user_id, route_path, can_access)
      SELECT u.id, '/admin/hr-onboarding', true
      FROM app_users u
      WHERE u.role = 'super_admin'
      ON CONFLICT (user_id, route_path) DO NOTHING;
    `,
  },
  {
    name: 'V67_app_screens_catalog',
    version: 67,
    sql: `
      CREATE TABLE IF NOT EXISTS app_screens (
        id SERIAL PRIMARY KEY,
        route_path VARCHAR(255) NOT NULL UNIQUE,
        label VARCHAR(255) NOT NULL,
        group_name VARCHAR(100) NOT NULL,
        sort_order INTEGER DEFAULT 0,
        is_active BOOLEAN DEFAULT true,
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE app_screens ADD COLUMN IF NOT EXISTS label VARCHAR(255) NOT NULL DEFAULT '';
      ALTER TABLE app_screens ADD COLUMN IF NOT EXISTS group_name VARCHAR(100) NOT NULL DEFAULT 'Hệ thống';
      ALTER TABLE app_screens ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0;
      ALTER TABLE app_screens ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
      ALTER TABLE app_screens ADD COLUMN IF NOT EXISTS description TEXT;
      ALTER TABLE app_screens ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
      ALTER TABLE app_screens ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

      CREATE INDEX IF NOT EXISTS idx_app_screens_group_name ON app_screens(group_name);
      CREATE INDEX IF NOT EXISTS idx_app_screens_is_active ON app_screens(is_active);
      CREATE INDEX IF NOT EXISTS idx_app_screens_sort_order ON app_screens(sort_order);

      DROP TRIGGER IF EXISTS trg_app_screens_updated_at ON app_screens;
      CREATE TRIGGER trg_app_screens_updated_at
        BEFORE UPDATE ON app_screens
        FOR EACH ROW
        EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V68_centers_contact_email',
    version: 68,
    sql: `
      ALTER TABLE centers
        ADD COLUMN IF NOT EXISTS email VARCHAR(255);
      ALTER TABLE centers
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

      WITH mappings(short_code, display_name, email) AS (
        VALUES
          ('toky', 'Tô Ký', 'contact.toky@mindx.com.vn'),
          ('phanvantri', 'Phan Văn Trị', 'contact.phanvantri@mindx.com.vn'),
          ('quangtrung', 'Quang Trung', 'contact.quangtrung@mindx.com.vn'),
          ('truongchinh', 'Trường Chinh', 'contact.truongchinh@mindx.com.vn'),
          ('songhanh', 'Song Hành', 'contact.songhanh@mindx.com.vn'),
          ('phanxichlong', 'Phan Xích Long', 'contact.phanxichlong@mindx.com.vn'),
          ('nguyenxi', 'Nguyễn Xí', 'contact.nguyenxi@mindx.com.vn'),
          ('phamvandong', 'Phạm Văn Đồng', 'contact.phamvandong@mindx.com.vn'),
          ('levanviet', 'Lê Văn Việt', 'contact.levanviet@mindx.com.vn'),
          ('phamngulao', 'Phạm Ngũ Lão', 'contact.phamngulao@mindx.com.vn'),
          ('haithuonglanong', 'HTLO (Hải Thượng Lãn Ông)', 'contact.haithuonglanong@mindx.com.vn'),
          ('haithuonglanong', 'Hải Thượng Lãn Ông', 'contact.haithuonglanong@mindx.com.vn'),
          ('3thang2', '3T2 (3 Tháng 2)', 'contact.3thang2@mindx.com.vn'),
          ('3thang2', '3 Tháng 2', 'contact.3thang2@mindx.com.vn'),
          ('3thang2', 'Đường 3/2', 'contact.3thang2@mindx.com.vn'),
          ('phumyhung', 'Phú Mỹ Hưng', 'contact.phumyhung@mindx.com.vn'),
          ('himlam', 'Him Lam', 'contact.himlam@mindx.com.vn'),
          ('18hcm', '18+ HCM', 'contact.18hcm@mindx.com.vn'),
          ('tenlua', 'Tên Lửa', 'contact.tenlua@mindx.com.vn'),
          ('taythanh', 'Tây Thạnh', 'contact.taythanh@mindx.com.vn'),
          ('luybanbich', 'Lũy Bán Bích', 'contact.luybanbich@mindx.com.vn'),
          ('online', 'HCM Online', 'contact.online@mindx.com.vn'),
          ('online', 'MindX - Online', 'contact.online@mindx.com.vn'),
          ('multimedia', 'X Art', 'contact.multimedia@mindx.com.vn'),
          ('multimedia', 'MindX Digital Art', 'contact.multimedia@mindx.com.vn'),
          ('hoangdaothuy', 'Hoàng Đạo Thúy', 'contact.hoangdaothuy@mindx.com.vn'),
          ('nguyenphongsac', 'Nguyễn Phong Sắc', 'contact.nguyenphongsac@mindx.com.vn'),
          ('nguyenchithanh', 'Nguyễn Chí Thanh', 'contact.nguyenchithanh@mindx.com.vn'),
          ('hamnghi', 'Hàm Nghi', 'contact.hamnghi@mindx.com.vn'),
          ('minhkhai', 'Minh Khai', 'contact.minhkhai@mindx.com.vn'),
          ('nguyenhuutho', 'Nguyễn Hữu Thọ', 'contact.nguyenhuutho@mindx.com.vn'),
          ('longbien', 'Long Biên', 'contact.longbien@mindx.com.vn'),
          ('nguyenvancu', 'Nguyễn Văn Cừ', 'contact.nguyenvancu@mindx.com.vn'),
          ('vanphu', 'Văn Phú', 'contact.vanphu@mindx.com.vn'),
          ('tranphu', 'Trần Phú', 'contact.tranphu@mindx.com.vn'),
          ('thanhcong', 'Thành Công', 'contact.thanhcong@mindx.com.vn'),
          ('18hn', '18+ HN', 'contact.18hn@mindx.com.vn'),
          ('bienhoa', 'Biên Hòa', 'contact.bienhoa@mindx.com.vn'),
          ('bienhoa', 'Đồng Nai', 'contact.bienhoa@mindx.com.vn'),
          ('cantho', 'Cần Thơ', 'contact.cantho@mindx.com.vn'),
          ('vungtau', 'Vũng Tàu', 'contact.vungtau@mindx.com.vn'),
          ('dian', 'Dĩ An', 'contact.dian@mindx.com.vn'),
          ('thudaumot', 'Thủ Dầu Một', 'contact.thudaumot@mindx.com.vn'),
          ('halong', 'Hạ Long (Quảng Ninh)', 'contact.halong@mindx.com.vn'),
          ('halong', 'Quảng Ninh', 'contact.halong@mindx.com.vn'),
          ('haiphong', 'Hải Phòng', 'contact.haiphong@mindx.com.vn'),
          ('bacninh', 'Bắc Ninh', 'contact.bacninh@mindx.com.vn'),
          ('vinhphuc', 'Vĩnh Phúc', 'contact.vinhphuc@mindx.com.vn'),
          ('thainguyen', 'Thái Nguyên', 'contact.thainguyen@mindx.com.vn'),
          ('phutho', 'Phú Thọ', 'contact.phutho@mindx.com.vn'),
          ('danang', 'Đà Nẵng', 'contact.danang@mindx.com.vn'),
          ('nghean', 'Nghệ An', 'contact.nghean@mindx.com.vn'),
          ('thanhhoa', 'Thanh Hóa', 'contact.thanhhoa@mindx.com.vn')
      )
      UPDATE centers c
        SET email = m.email
      FROM mappings m
      WHERE LOWER(COALESCE(c.short_code, '')) = LOWER(m.short_code)
         OR LOWER(TRIM(COALESCE(c.display_name, ''))) = LOWER(TRIM(m.display_name))
         OR LOWER(TRIM(COALESCE(c.full_name, ''))) = LOWER(TRIM(m.display_name))
         OR LOWER(COALESCE(c.display_name, '')) LIKE '%' || LOWER(TRIM(m.display_name)) || '%'
         OR LOWER(COALESCE(c.full_name, '')) LIKE '%' || LOWER(TRIM(m.display_name)) || '%';
    `,
  },
  {
    name: 'V69_multiple_select_question_type',
    version: 69,
    sql: `
      -- Thêm loại câu hỏi multiple_select vào constraint
      ALTER TABLE training_assignment_questions
        DROP CONSTRAINT IF EXISTS training_assignment_questions_question_type_check;

      ALTER TABLE training_assignment_questions
        ADD CONSTRAINT training_assignment_questions_question_type_check
        CHECK (question_type IN ('multiple_choice', 'multiple_select', 'true_false', 'short_answer', 'essay'));
    `,
  },
  {
    name: 'V43_add_watched_status_to_training',
    version: 43,
    sql: `
      -- 1. Cập nhật ràng buộc CHECK để hỗ trợ trạng thái 'watched'
      ALTER TABLE training_teacher_video_scores 
      DROP CONSTRAINT IF EXISTS training_teacher_video_scores_completion_status_check;
      
      ALTER TABLE training_teacher_video_scores 
      ADD CONSTRAINT training_teacher_video_scores_completion_status_check 
      CHECK (completion_status IN ('not_started', 'in_progress', 'watched', 'completed'));

      -- 2. Chuyển các bản ghi đang là 'completed' nhưng chưa có điểm (score = 0) sang 'watched'
      -- Điều này giúp sửa dữ liệu cũ bị sai lệch
      UPDATE training_teacher_video_scores
      SET completion_status = 'watched'
      WHERE completion_status = 'completed' AND (score IS NULL OR score < 7);
    `,
  },
  {
    name: 'V70_leave_requests_center_snapshot',
    version: 70,
    sql: `
      DO $$
      BEGIN
        IF to_regclass('public.leave_requests') IS NOT NULL THEN
          ALTER TABLE leave_requests
            ADD COLUMN IF NOT EXISTS center_id INTEGER REFERENCES centers(id);
          ALTER TABLE leave_requests
            ADD COLUMN IF NOT EXISTS campus_bu_email VARCHAR(255);
        END IF;
      END $$;
    `,
  },
  {
    name: 'V70_centers_address_map_link',
    version: 70,
    sql: `
      -- Thêm cột address và map_link vào centers table
      ALTER TABLE centers
        ADD COLUMN IF NOT EXISTS address VARCHAR(500);
      ALTER TABLE centers
        ADD COLUMN IF NOT EXISTS map_link VARCHAR(500);

      -- Cập nhật dữ liệu centers với địa chỉ và Google Maps link từ Hà Nội
      WITH ha_noi_data(full_name, display_name, address, map_link) AS (
        VALUES
          ('MindX Hoàng Đạo Thúy', 'Hoàng Đạo Thúy', 'Tầng 2, Tòa 29T1 Hoàng Đạo Thúy, Cầu Giấy, Hà Nội', 'https://www.google.com/maps/search/MindX+Hoàng+Đạo+Thúy'),
          ('MindX Nguyễn Chí Thanh', 'Nguyễn Chí Thanh', 'Tầng 5, 71 Nguyễn Chí Thanh, Đống Đa, Hà Nội', 'https://www.google.com/maps/search/MindX+71+Nguyễn+Chí+Thanh'),
          ('MindX Thành Công', 'Thành Công', 'Tầng 6, Toà C, 22 Thành Công, Ba Đình, Hà Nội', 'https://www.google.com/maps/search/MindX+22+Thành+Công'),
          ('MindX Nguyễn Phong Sắc', 'Nguyễn Phong Sắc', 'Tầng 6, 107 Nguyễn Phong Sắc, Cầu Giấy, Hà Nội', 'https://www.google.com/maps/search/MindX+107+Nguyễn+Phong+Sắc'),
          ('MindX Minh Khai', 'Minh Khai', 'Tầng 4, 505 Minh Khai, Hai Bà Trưng, Hà Nội', 'https://www.google.com/maps/search/MindX+505+Minh+Khai'),
          ('MindX Hà Đông', 'Hà Đông', 'Tầng 7, tòa nhà Mac Plaza, Số 10 Trần Phú, Hà Đông, Hà Nội', 'https://www.google.com/maps/search/MindX+Mac+Plaza+Trần+Phú'),
          ('MindX Nguyễn Hoàng', 'Nguyễn Hoàng', 'Tầng 3, Dolphin Plaza, 28 Trần Bình, Nam Từ Liêm, Hà Nội', 'https://www.google.com/maps/search/MindX+Dolphin+Plaza'),
          ('MindX Nguyễn Tuân', 'Nguyễn Tuân', 'Tòa FS - GoldSeason, 47 Nguyễn Tuân, Thanh Xuân, Hà Nội', 'https://www.google.com/maps/search/MindX+47+Nguyễn+Tuân'),
          ('MindX Ocean Park', 'Ocean Park', 'Lô HD03 - SP.BH90, Vinhomes Ocean Park 1, Gia Lâm, Hà Nội', 'https://www.google.com/maps/search/MindX+Ocean+Park'),
          ('MindX Linh Đàm', 'Linh Đàm', 'Tầng 5, Hudland Tower, Nguyễn Hữu Thọ, Hoàng Mai, Hà Nội', 'https://www.google.com/maps/search/MindX+Hudland+Tower')
      )
      UPDATE centers c
      SET address = d.address, map_link = d.map_link
      FROM ha_noi_data d
      WHERE c.full_name = d.full_name
        OR c.display_name = d.display_name
        OR LOWER(c.full_name) LIKE '%' || LOWER(d.display_name) || '%';

      -- Cập nhật dữ liệu centers với địa chỉ và Google Maps link từ TP. Hồ Chí Minh
      WITH hcm_data(full_name, display_name, address, map_link) AS (
        VALUES
          ('MindX Điện Biên Phủ', 'Điện Biên Phủ', 'Lầu 2, 253 Điện Biên Phủ, Quận 3, TP. Hồ Chí Minh', 'https://www.google.com/maps/search/MindX+253+Điện+Biên+Phủ'),
          ('MindX Phan Văn Trị', 'Phan Văn Trị', '672A28 Phan Văn Trị, Gò Vấp, TP. Hồ Chí Minh', 'https://www.google.com/maps/search/MindX+Phan+Văn+Trị'),
          ('MindX Hoàng Văn Thụ', 'Hoàng Văn Thụ', 'Lầu 2, 431A Hoàng Văn Thụ, Tân Bình, TP. Hồ Chí Minh', 'https://www.google.com/maps/search/MindX+431A+Hoàng+Văn+Thụ'),
          ('MindX Thảo Điền', 'Thảo Điền', 'Lầu 2, 19 Đường 46, Thảo Điền, Quận 2, TP. Hồ Chí Minh', 'https://www.google.com/maps/search/MindX+Thảo+Điền'),
          ('MindX Trung Sơn', 'Trung Sơn', 'Lầu 2, 195 Đường 9A, KDC Trung Sơn, Bình Chánh, TP. Hồ Chí Minh', 'https://www.google.com/maps/search/MindX+Trung+Sơn'),
          ('MindX Phan Đăng Lưu', 'Phan Đăng Lưu', 'Tòa nhà Dali, 24C Phan Đăng Lưu, Bình Thạnh, TP. Hồ Chí Minh', 'https://www.google.com/maps/search/MindX+24C+Phan+Đăng+Lưu'),
          ('MindX Tây Thạnh', 'Tây Thạnh', 'Tầng 4, 322 Tây Thạnh, Tân Phú, TP. Hồ Chí Minh', 'https://www.google.com/maps/search/MindX+322+Tây+Thạnh'),
          ('MindX Thủ Đức', 'Thủ Đức', 'Lê Văn Việt, Quận 9, TP. Hồ Chí Minh', 'https://www.google.com/maps/search/MindX+Lê+Văn+Việt'),
          ('MindX Phú Mỹ Hưng', 'Phú Mỹ Hưng', 'Quận 7, TP. Hồ Chí Minh', 'https://www.google.com/maps/search/MindX+Phú+Mỹ+Hưng')
      )
      UPDATE centers c
      SET address = d.address, map_link = d.map_link
      FROM hcm_data d
      WHERE c.full_name = d.full_name
        OR c.display_name = d.display_name
        OR LOWER(c.full_name) LIKE '%' || LOWER(d.display_name) || '%';

      -- Cập nhật dữ liệu centers tại các tỉnh khác
      WITH other_provinces(display_name, region, address, map_link) AS (
        VALUES
          ('Đà Nẵng', 'Đà Nẵng', 'Quận Hải Châu, Đà Nẵng', 'https://www.google.com/maps/search/MindX+Đà+Nẵng'),
          ('Hải Phòng', 'Hải Phòng', 'Quận Ngô Quyền, Hải Phòng', 'https://www.google.com/maps/search/MindX+Hải+Phòng'),
          ('Bình Dương', 'Bình Dương', 'Thủ Dầu Một, Bình Dương', 'https://www.google.com/maps/search/MindX+Bình+Dương'),
          ('Cần Thơ', 'Cần Thơ', 'Ninh Kiều, Cần Thơ', 'https://www.google.com/maps/search/MindX+Cần+Thơ'),
          ('Vũng Tàu', 'Vũng Tàu', 'TP. Vũng Tàu', 'https://www.google.com/maps/search/MindX+Vũng+Tàu')
      )
      UPDATE centers c
      SET address = d.address, map_link = d.map_link
      FROM other_provinces d
      WHERE LOWER(c.display_name) = LOWER(d.display_name)
        OR LOWER(c.region) = LOWER(d.region)
        OR LOWER(c.full_name) LIKE '%' || LOWER(d.display_name) || '%';
    `,
  },
  {
    name: 'V71_centers_complete_address_update',
    version: 71,
    sql: `
      -- V71: Cập nhật địa chỉ chi tiết từ website chính thức mindx.edu.vn
      -- Bao gồm 44 cơ sở tại Việt Nam

      -- Hà Nội (8 cơ sở)
      WITH hanoi_centers(display_name, address, map_link) AS (
        VALUES
          ('Hoàng Đạo Thúy', 'Tầng 2, Toà nhà 29T1 Hoàng Đạo Thuý, Phường Yên Hoà, Quận Cầu Giấy, Hà Nội', 'https://www.google.com/maps/search/29T1+Hoàng+Đạo+Thúy+Hà+Nội'),
          ('Nguyễn Chí Thanh', 'Tầng 5, Số 71 Nguyễn Chí Thanh, Phường Giảng Võ, Quận Ba Đình, Hà Nội', 'https://www.google.com/maps/search/71+Nguyễn+Chí+Thanh+Hà+Nội'),
          ('Thành Công', 'Tầng 2, Toà nhà Nhà Sách Nhân Văn, 1 Trường Chinh, Phường Bảy Hiền, Quận Tân Bình, Hà Nội', 'https://www.google.com/maps/search/Thành+Công+Hà+Nội'),
          ('Nguyễn Phong Sắc', 'Tầng 6, Số 107 Nguyễn Phong Sắc, Phường Cầu Giấy, Quận Cầu Giấy, Hà Nội', 'https://www.google.com/maps/search/107+Nguyễn+Phong+Sắc+Cầu+Giấy+Hà+Nội'),
          ('Minh Khai', 'Tầng 4, Số 505 Minh Khai, Phường Vĩnh Tuy, Quận Hai Bà Trưng, Hà Nội', 'https://www.google.com/maps/search/505+Minh+Khai+Hà+Nội'),
          ('Hà Đông', 'Tầng 3, Toà nhà Cao cấp Westa, 102 Trần Phú, Phường Hà Đông, Quận Hà Đông, Hà Nội', 'https://www.google.com/maps/search/102+Trần+Phú+Hà+Đông+Hà+Nội'),
          ('Ocean Park', 'Lô thương mại số HD03 - SP.BH90, Vinhome Ocean Park 1, xã Gia Lâm, Hà Nội', 'https://www.google.com/maps/search/Vinhome+Ocean+Park+1+Gia+Lâm+Hà+Nội'),
          ('Linh Đàm', 'Tầng 5, Toà Hudland Tower, Lô A-CC7, Nguyễn Hữu Thọ, Phường Định Công, Hoàng Mai, Hà Nội', 'https://www.google.com/maps/search/Nguyễn+Hữu+Thọ+Định+Công+Hà+Nội')
      )
      UPDATE centers c
      SET address = d.address, map_link = d.map_link
      FROM hanoi_centers d
      WHERE LOWER(c.display_name) = LOWER(d.display_name)
        OR LOWER(c.full_name) LIKE '%' || LOWER(d.display_name) || '%';

      -- TP. Hồ Chí Minh (19 cơ sở)
      WITH hcm_centers(display_name, address, map_link) AS (
        VALUES
          ('Nguyễn Xí', 'Tầng trệt và Tầng 1, Số 223 Nguyễn Xí, Phường Bình Lợi Trung, Quận Bình Thạnh, TP HCM', 'https://www.google.com/maps/search/223+Nguyễn+Xí+TPHCM'),
          ('Tên Lửa', 'Số 174-176, Đường số 1, Khu đô thị Tên Lửa, Phường An Lạc, Quận Bình Tân, TP HCM', 'https://www.google.com/maps/search/174+Tên+Lửa+TPHCM'),
          ('Tây Thạnh', 'Tầng 4, Toà nhà số 322 Tây Thạnh, Phường Tây Thạnh, Quận Tân Phú, TP HCM', 'https://www.google.com/maps/search/322+Tây+Thạnh+TPHCM'),
          ('Him Lam', 'Số 165-167 Nguyễn Thị Thập, Khu Đô Thị Mới Him Lam, Phường Tân Hưng, Quận 7, TP HCM', 'https://www.google.com/maps/search/165-167+Nguyễn+Thị+Thập+TPHCM'),
          ('Song Hành', 'Tầng 2, số 02 Song Hành, Phường Bình Trưng, Quận 2, TP HCM', 'https://www.google.com/maps/search/02+Song+Hành+TPHCM'),
          ('Hải Thượng Lãn Ông', 'Tầng trệt và lầu 1, Tòa nhà số 39 Hải Thượng Lãn Ông, Phường Chợ Lớn, Quận 5, TP HCM', 'https://www.google.com/maps/search/39+Hải+Thượng+Lãn+Ông+TPHCM'),
          ('Quang Trung', 'Lầu 1, số 1 Quang Trung, phường 10, Quận Gò Vấp, TP HCM', 'https://www.google.com/maps/search/1+Quang+Trung+Gò+Vấp+TPHCM'),
          ('Luỹ Bán Bích', 'Tầng 3-4, 414 Luỹ Bán Bích, Phường Tân Phú, Quận Tân Phú, TP HCM', 'https://www.google.com/maps/search/414+Lũy+Bán+Bích+TPHCM'),
          ('Trường Chinh', 'Tầng 2, Toà nhà Nhà Sách Nhân Văn, 1 Trường Chinh, Phường Bảy Hiền, Quận Tân Bình, TP HCM', 'https://www.google.com/maps/search/1+Trường+Chinh+TPHCM'),
          ('Phan Văn Trị', 'Tầng 1, 3 & 5, 672A28 Phan Văn Trị, Phường Gò Vấp, Quận Gò Vấp, TP HCM', 'https://www.google.com/maps/search/672A28+Phan+Văn+Trị+Gò+Vấp+TPHCM'),
          ('Tô Ký', 'Tầng 4, Công Viên Phần Mềm Quang Trung, 1 Tô Ký, phường Trung Mỹ Tây, Quận 12, TP HCM', 'https://www.google.com/maps/search/1+Tô+Ký+Công+Viên+Phần+Mềm+Quang+Trung+TPHCM'),
          ('Phú Mỹ Hưng', 'Số 490, Phường Tân Hưng, Quận 7, TP HCM', 'https://www.google.com/maps/search/490+Phạm+Thái+Bường+TPHCM'),
          ('Phạm Ngũ Lão', 'Tầng 9, Tòa nhà International Plaza, 343 Phạm Ngũ Lão, Phường Bến Thành, Quận 1, TP HCM', 'https://www.google.com/maps/search/343+Phạm+Ngũ+Lão+TPHCM'),
          ('Thủ Đức', 'Căn A23-A25, Khu A, dự án Saigon Villas Hill, 99 Lê Văn Việt, Phường Tăng Nhơn Phú, Thủ Đức, TP HCM', 'https://www.google.com/maps/search/99+Lê+Văn+Việt+TPHCM'),
          ('Phạm Văn Đồng', 'Lầu 2, 120-122 Kha Vạn Cân, Phường Hiệp Bình, Thủ Đức, TP HCM', 'https://www.google.com/maps/search/120-122+Phạm+Văn+Đồng+TPHCM'),
          ('Phan Xích Long', 'Tầng 8, Tòa nhà 261-263 Phan Xích Long, Phường Cầu Kiệu, Quận Phú Nhuận, TP HCM', 'https://www.google.com/maps/search/261-263+Phan+Xích+Long+TPHCM'),
          ('Ba Tháng Hai', 'Tầng trệt và lầu 1, 614-616-618 đường Ba Tháng Hai, Phường Diên Hồng, Quận 10, TP HCM', 'https://www.google.com/maps/search/618+Đường+3/2+TPHCM'),
          ('Nguyễn Duy Trinh', 'Tầng trệt và tầng lửng L.01, 383 Nguyễn Duy Trinh, Phường Bình Trưng, Quận 2, TP HCM', 'https://www.google.com/maps/search/383+Nguyễn+Duy+Trinh+Bình+Trưng+TPHCM'),
          ('Hoàng Văn Thụ', 'Lầu 2, Tòa nhà Dali, 431A Hoàng Văn Thụ, Phường Tân Bình, Quận Tân Bình, TP HCM', 'https://www.google.com/maps/search/MindX+431A+Hoàng+Văn+Thụ')
      )
      UPDATE centers c
      SET address = d.address, map_link = d.map_link
      FROM hcm_centers d
      WHERE LOWER(c.display_name) = LOWER(d.display_name)
        OR LOWER(c.full_name) LIKE '%' || LOWER(d.display_name) || '%';

      -- Các tỉnh khác (17 cơ sở)
      WITH other_provinces_data(display_name, region, address, map_link) AS (
        VALUES
          ('Bắc Ninh', 'Bắc Ninh', 'Tầng 4, toà nhà Dương Tuấn, Đường Lê Thái Tổ, Phường Võ Cường, Bắc Ninh', 'https://www.google.com/maps/search/Lê+Thái+Tổ+Bắc+Ninh'),
          ('Đà Nẵng', 'Đà Nẵng', 'Tầng 5, Khu A1, Tòa nhà Vĩnh Trung Plaza, 255-257 Hùng Vương, Phường Thanh Khê, Đà Nẵng', 'https://www.google.com/maps/search/255-257+Hùng+Vương+Đà+Nẵng'),
          ('Hải Phòng', 'Hải Phòng', 'Tầng 2, toà nhà Bạch Đằng, 268 Trần Nguyên Hãn, Phường An Biên, Hải Phòng', 'https://www.google.com/maps/search/268+Trần+Nguyên+Hãn+Hải+Phòng'),
          ('Cần Thơ', 'Cần Thơ', 'Tầng 01, 153Q Trần Hưng Đạo, Phường Ninh Kiều, Cần Thơ', 'https://www.google.com/maps/search/153Q+Trần+Hưng+Đạo+Ninh+Kiều+Cần+Thơ'),
          ('Vũng Tàu', 'Vũng Tàu', 'Tầng 4, toà nhà Viettel Vũng Tàu, 205A Lê Hồng Phong, Phường Tam Thắng, Vũng Tàu', 'https://www.google.com/maps/search/205A+Lê+Hồng+Phong+Vũng+Tàu'),
          ('Bình Dương', 'Bình Dương', 'Tầng 2, toà nhà Becamex Tower, 230 Đại Lộ Bình Dương, Phường Phú Lợi, Thủ Dầu Một, Bình Dương', 'https://www.google.com/maps/search/230+Đại+Lộ+Bình+Dương+Thủ+Dầu+Một'),
          ('Đồng Nai', 'Đồng Nai', 'Tầng 2, Tòa nhà Nguyễn Kim, 253 Phạm Văn Thuận, Phường Tam Hiệp, Biên Hòa, Đồng Nai', 'https://www.google.com/maps/search/253+Phạm+Văn+Thuận+Biên+Hòa'),
          ('Phú Thọ', 'Phú Thọ', 'Tầng 2, TTTM Happy Land, 1606A Hùng Vương, Việt Trì, Phú Thọ', 'https://www.google.com/maps/search/1606A+Hùng+Vương+Việt+Trì+Phú+Thọ'),
          ('Vĩnh Phúc', 'Vĩnh Phúc', 'Tầng 2, Tòa nhà Viettel Vĩnh Phúc, Lô S1, Khu đô thị chùa Hà Tiên, Vĩnh Yên, Vĩnh Phúc', 'https://www.google.com/maps/search/Tòa+Viettel+Vĩnh+Phúc+Trần+Phú+Vĩnh+Yên'),
          ('Thái Nguyên', 'Thái Nguyên', 'Tầng 3, Tòa nhà Viettel, Số 4 Hoàng Văn Thụ, Phường Phan Đình Phùng, Thái Nguyên', 'https://www.google.com/maps/search/4+Hoàng+Văn+Thụ+Thái+Nguyên'),
          ('Thanh Hóa', 'Thanh Hóa', 'Tầng 3, Tòa nhà Viettel, Nam Đại Lộ Lê Lợi, Phường Hạc Thành, Thanh Hóa', 'https://www.google.com/maps/search/Đại+Lộ+Lê+Lợi+Thanh+Hóa'),
          ('Nghệ An', 'Nghệ An', 'Tầng 2, toà nhà Viettel, Số 67 Đại Lộ Lê Nin, Phường Vinh Phú, Vinh, Nghệ An', 'https://www.google.com/maps/search/67+Đại+Lộ+Lê+Nin+Vinh+Nghệ+An'),
          ('Quảng Ninh', 'Quảng Ninh', 'Tầng 2, số 70 Nguyễn Văn Cừ, Phường Hạ Long, Hạ Long, Quảng Ninh', 'https://www.google.com/maps/search/70+Nguyễn+Văn+Cừ+Hạ+Long+Quảng+Ninh'),
          ('Dĩ An', 'Bình Dương', 'Tầng 3, 76 Nguyễn An Ninh, Phường Dĩ An, Dĩ An, Bình Dương', 'https://www.google.com/maps/search/76+Nguyễn+An+Ninh+Dĩ+An'),
          ('Lái Thiêu', 'Bình Dương', 'Tầng 2, số 40 Lái Thiêu 1, phường Lái Thiêu, Thuận An, Bình Dương', 'https://www.google.com/maps/search/40+Lái+Thiêu+1+Thuận+An+Bình+Dương'),
          ('Đình Bảng', 'Bắc Ninh', 'Số 1 Nguyễn Văn Trỗi, Đình Bảng, Từ Sơn, Bắc Ninh', 'https://www.google.com/maps/search/Số+1+Nguyễn+Văn+Trỗi+Đình+Bảng+Từ+Sơn')
      )
      UPDATE centers c
      SET address = d.address, map_link = d.map_link
      FROM other_provinces_data d
      WHERE LOWER(c.display_name) = LOWER(d.display_name)
        OR LOWER(c.full_name) LIKE '%' || LOWER(d.display_name) || '%'
        OR LOWER(c.region) = LOWER(d.region);
    `,
  },
  {
    name: 'V72_centers_address_corrections',
    version: 72,
    sql: `
      -- V72: Cập nhật địa chỉ chính xác hơn và Google Maps direct links từ user feedback

      -- Hà Nội corrections (5 centers)
      UPDATE centers
      SET address = 'Tầng 1 và tầng 2, Tòa A3 Vinhomes Gardenia Hàm Nghi, Quận Nam Từ Liêm, Hà Nội',
          map_link = 'https://maps.app.goo.gl/5BEAocQ5yEtwYnfA9'
      WHERE LOWER(display_name) LIKE '%hàm nghi%' OR LOWER(full_name) LIKE '%hàm nghi%';

      UPDATE centers
      SET address = 'Tầng 5, Toà nhà Hudland, 06 Nguyễn Hữu Thọ, Phường Hoàng Liệt, Quận Hoàng Mai, Hà Nội',
          map_link = 'https://maps.app.goo.gl/gMpTg8cjeeUtLo5W8'
      WHERE LOWER(display_name) LIKE '%nguyễn hữu thọ%' OR LOWER(display_name) LIKE '%linh đàm%' OR LOWER(full_name) LIKE '%hữu thọ%';

      UPDATE centers
      SET address = 'Tầng 2, 98 Nguyễn Văn Cừ, Phường Bồ Đề, Quận Long Biên, Hà Nội',
          map_link = 'https://maps.app.goo.gl/mnCmPmMfVihCrFic8'
      WHERE LOWER(display_name) LIKE '%nguyễn văn cừ%' OR LOWER(full_name) LIKE '%cừ%';

      UPDATE centers
      SET address = 'Tầng 2, Tòa V1 Văn Phú Victoria, Khu đô thị Văn Phú, Phường Phú La, Quận Hà Đông, Hà Nội',
          map_link = 'https://maps.app.goo.gl/EwXen2QSHzShwxG16'
      WHERE LOWER(display_name) LIKE '%văn phú%' OR LOWER(full_name) LIKE '%văn phú%';

      UPDATE centers
      SET address = 'Tầng 7, Toà nhà MAC Plaza, 10 Trần Phú, Phường Mộ Lao, Quận Hà Đông, Hà Nội',
          map_link = 'https://maps.app.goo.gl/U7MfFTByCc7Zu6x3A'
      WHERE LOWER(display_name) LIKE '%trần phú%' OR LOWER(display_name) LIKE '%hà đông%' OR LOWER(full_name) LIKE '%trần phú%';

      -- TP. Hồ Chí Minh corrections (2 centers)
      UPDATE centers
      SET address = 'Tầng 3&4, 414 Lũy Bán Bích, Phường Hòa Thạnh, Quận Tân Phú, TP HCM',
          map_link = 'https://maps.app.goo.gl/7xsjJ6P46CGj3zt77'
      WHERE LOWER(display_name) LIKE '%luỹ%' OR LOWER(display_name) LIKE '%lũy%' OR LOWER(full_name) LIKE '%bán bích%';

      UPDATE centers
      SET address = 'Tầng trệt và tầng 2, 618 đường 3/2, Phường 14, Quận 10, TP HCM',
          map_link = 'https://maps.app.goo.gl/mwCvsHx1Kw67gGFz6'
      WHERE LOWER(display_name) LIKE '%3/2%' OR LOWER(display_name) LIKE '%ba tháng hai%' OR LOWER(display_name) LIKE '%đường 3%' OR LOWER(full_name) LIKE '%ba tháng%';
    `,
  },
  {
    name: 'V73_centers_long_bien_hanoi',
    version: 73,
    sql: `
      -- V73: Thêm/cập nhật Long Biên center - Vinhomes Riverside

      UPDATE centers
      SET address = 'Số 8, Shophouse, Nguyệt Quế 25, Khu đô thị Vinhomes Riverside, Phúc Lợi, Hà Nội, Việt Nam',
          map_link = 'https://maps.app.goo.gl/aJ8wrf23PBT1ckR98'
      WHERE LOWER(display_name) LIKE '%long biên%' OR LOWER(full_name) LIKE '%long biên%' OR LOWER(full_name) LIKE '%vinhomes riverside%';

      -- Nếu center chưa tồn tại, có thể thêm mới (uncomment if needed)
      -- INSERT INTO centers (region, short_code, full_name, display_name, address, map_link, status)
      -- VALUES ('Hà Nội', 'longbien', 'MindX Long Biên', 'Long Biên', 'Số 8, Shophouse, Nguyệt Quế 25, Khu đô thị Vinhomes Riverside, Phúc Lợi, Hà Nội, Việt Nam', 'https://maps.app.goo.gl/aJ8wrf23PBT1ckR98', 'Active')
      -- ON CONFLICT (short_code) DO UPDATE SET address = EXCLUDED.address, map_link = EXCLUDED.map_link;
    `,
  },
  {
    name: 'V74_event_schedule_upgrade_hybrid_teams',
    version: 74,
    sql: `
      -- V74: Nâng cấp lịch sự kiện chung để hỗ trợ online/offline + hybrid Teams + duyệt giảng

      -- 1) Chuẩn hóa dữ liệu centers cho use-case hiển thị địa chỉ + bản đồ
      ALTER TABLE centers ADD COLUMN IF NOT EXISTS full_address TEXT;
      ALTER TABLE centers ADD COLUMN IF NOT EXISTS map_url TEXT;
      ALTER TABLE centers ADD COLUMN IF NOT EXISTS latitude DECIMAL(10, 7);
      ALTER TABLE centers ADD COLUMN IF NOT EXISTS longitude DECIMAL(10, 7);
      ALTER TABLE centers ADD COLUMN IF NOT EXISTS hotline VARCHAR(50);

      UPDATE centers
      SET
        full_address = COALESCE(NULLIF(full_address, ''), address),
        map_url = COALESCE(NULLIF(map_url, ''), map_link)
      WHERE full_address IS NULL
         OR map_url IS NULL;

      -- 2) Mở rộng event_schedules cho online/offline/hybrid + teams + participants + status
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS mode VARCHAR(20) DEFAULT 'online';
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS center_id INTEGER REFERENCES centers(id) ON DELETE SET NULL;
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS room VARCHAR(255);
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS dia_chi_su_kien TEXT;
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS map_url TEXT;
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS meeting_url TEXT;
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS meeting_id VARCHAR(255);
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS participants JSONB DEFAULT '[]'::jsonb;
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS attachments JSONB DEFAULT '[]'::jsonb;
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS lecture_reviewer VARCHAR(255);
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS trang_thai VARCHAR(30) DEFAULT 'scheduled';
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS reminder_offsets INT[] DEFAULT ARRAY[5, 15, 30, 60];
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS reminder_channels TEXT[] DEFAULT ARRAY['in_app', 'email'];
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS allow_registration BOOLEAN DEFAULT false;
      ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS slot_limit INTEGER;

      -- Đồng bộ mode/address/map từ dữ liệu cũ nếu có
      UPDATE event_schedules
      SET mode = COALESCE(NULLIF(mode, ''), 'online')
      WHERE mode IS NULL OR mode = '';

      UPDATE event_schedules es
      SET
        dia_chi_su_kien = COALESCE(es.dia_chi_su_kien, c.full_address, c.address),
        map_url = COALESCE(es.map_url, c.map_url, c.map_link)
      FROM centers c
      WHERE es.center_id = c.id
        AND (es.dia_chi_su_kien IS NULL OR es.map_url IS NULL);

      ALTER TABLE event_schedules DROP CONSTRAINT IF EXISTS event_schedules_mode_check;
      ALTER TABLE event_schedules
        ADD CONSTRAINT event_schedules_mode_check
        CHECK (LOWER(mode) IN ('online', 'offline'));

      ALTER TABLE event_schedules DROP CONSTRAINT IF EXISTS event_schedules_status_check;
      ALTER TABLE event_schedules
        ADD CONSTRAINT event_schedules_status_check
        CHECK (LOWER(trang_thai) IN ('scheduled', 'completed', 'cancelled', 'rescheduled'));

      CREATE INDEX IF NOT EXISTS idx_event_schedules_mode ON event_schedules(mode);
      CREATE INDEX IF NOT EXISTS idx_event_schedules_center_id ON event_schedules(center_id);
      CREATE INDEX IF NOT EXISTS idx_event_schedules_status ON event_schedules(trang_thai);
      CREATE INDEX IF NOT EXISTS idx_event_schedules_start_end ON event_schedules(bat_dau_luc, ket_thuc_luc);

      -- 3) Bảng đăng ký duyệt giảng
      CREATE TABLE IF NOT EXISTS lecture_review_registrations (
        id BIGSERIAL PRIMARY KEY,
        event_id UUID NOT NULL REFERENCES event_schedules(id) ON DELETE CASCADE,
        te_leader_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
        teacher_code VARCHAR(50) NOT NULL REFERENCES teachers(code) ON DELETE RESTRICT,
        lecture_reviewer VARCHAR(255),
        date_regist TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        status VARCHAR(30) NOT NULL DEFAULT 'pending',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_lecture_review_registrations_event_teacher UNIQUE (event_id, teacher_code),
        CONSTRAINT lecture_review_registrations_status_check CHECK (LOWER(status) IN ('pending', 'approved', 'rejected', 'cancelled'))
      );

      CREATE INDEX IF NOT EXISTS idx_lrr_event_id ON lecture_review_registrations(event_id);
      CREATE INDEX IF NOT EXISTS idx_lrr_te_leader_id ON lecture_review_registrations(te_leader_id);
      CREATE INDEX IF NOT EXISTS idx_lrr_teacher_code ON lecture_review_registrations(teacher_code);
      CREATE INDEX IF NOT EXISTS idx_lrr_status ON lecture_review_registrations(status);

      DROP TRIGGER IF EXISTS trg_lecture_review_registrations_updated_at ON lecture_review_registrations;
      CREATE TRIGGER trg_lecture_review_registrations_updated_at
        BEFORE UPDATE ON lecture_review_registrations
        FOR EACH ROW
        EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V75_lecture_reviewer_meetings',
    version: 75,
    sql: `
      -- V75: Lưu meeting link riêng cho từng reviewer để không cần auto-create Teams meeting
      CREATE TABLE IF NOT EXISTS lecture_reviewer_meetings (
        id BIGSERIAL PRIMARY KEY,
        reviewer_name VARCHAR(255) NOT NULL UNIQUE,
        meeting_url TEXT,
        status VARCHAR(30) NOT NULL DEFAULT 'active',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT lecture_reviewer_meetings_status_check CHECK (LOWER(status) IN ('active', 'inactive'))
      );

      CREATE INDEX IF NOT EXISTS idx_lecture_reviewer_meetings_reviewer_name
        ON lecture_reviewer_meetings(reviewer_name);

      DROP TRIGGER IF EXISTS trg_lecture_reviewer_meetings_updated_at ON lecture_reviewer_meetings;
      CREATE TRIGGER trg_lecture_reviewer_meetings_updated_at
        BEFORE UPDATE ON lecture_reviewer_meetings
        FOR EACH ROW
        EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V76_add_review_lesson_to_lrr',
    version: 76,
    sql: `
      -- V76: Add review_lesson column to lecture_review_registrations
      ALTER TABLE lecture_review_registrations
        ADD COLUMN IF NOT EXISTS review_lesson TEXT;

      -- Ensure column exists if table already created in older environments
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'lecture_review_registrations' AND column_name = 'review_lesson'
        ) THEN
          ALTER TABLE lecture_review_registrations ADD COLUMN review_lesson TEXT;
        END IF;
      END
      $$;
    `,
  },
  {
    name: 'V77_system_events_tracking',
    version: 77,
    sql: `
      -- V77: Core tracking table used by metrics endpoints and client-side event batching
      CREATE TABLE IF NOT EXISTS system_events (
        id BIGSERIAL PRIMARY KEY,
        event_name VARCHAR(100) NOT NULL,
        user_id VARCHAR(255),
        session_id VARCHAR(100),
        properties JSONB NOT NULL DEFAULT '{}'::jsonb,
        user_agent VARCHAR(500) DEFAULT '',
        ip_address VARCHAR(45),
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_system_events_event_name_created_at
        ON system_events(event_name, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_system_events_created_at
        ON system_events(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_system_events_user_id_created_at
        ON system_events(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_system_events_session_id_created_at
        ON system_events(session_id, created_at DESC);
    `,
  },
  {
    name: 'V78_teacher_avatars',
    version: 78,
    sql: `
      CREATE TABLE IF NOT EXISTS teacher_avatars (
        teacher_email VARCHAR(255) PRIMARY KEY,
        avatar_url TEXT NOT NULL,
        avatar_storage_key TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      DROP TRIGGER IF EXISTS trg_teacher_avatars_updated_at ON teacher_avatars;
      CREATE TRIGGER trg_teacher_avatars_updated_at
        BEFORE UPDATE ON teacher_avatars
        FOR EACH ROW
        EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V79_chuyen_sau_cauhoi_image_url',
    version: 79,
    sql: `
      ALTER TABLE chuyen_sau_cauhoi
        ADD COLUMN IF NOT EXISTS image_url VARCHAR(1000);
    `,
  },

  // ═══════════════════════════════════════════════════════
  // V89: AI Usage Tracking, Rate Limiting & Caching
  // ═══════════════════════════════════════════════════════
  {
    name: 'V89_ai_usage_tracking',
    version: 89,
    sql: `
      -- Table 1: AI Usage Logs (tracking & monitoring)
      CREATE TABLE IF NOT EXISTS ai_usage_logs (
        id SERIAL PRIMARY KEY,
        user_email VARCHAR(255) NOT NULL,
        feature VARCHAR(100) NOT NULL,
        class_id VARCHAR(100),
        session_number INTEGER,
        model VARCHAR(50) NOT NULL,
        input_tokens INTEGER DEFAULT 0,
        output_tokens INTEGER DEFAULT 0,
        total_tokens INTEGER DEFAULT 0,
        estimated_cost DECIMAL(10, 6) DEFAULT 0,
        response_time_ms INTEGER,
        success BOOLEAN DEFAULT true,
        error_message TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_user_email ON ai_usage_logs(user_email);
      CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_created_at ON ai_usage_logs(created_at);
      CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_feature ON ai_usage_logs(feature);
      CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_user_date ON ai_usage_logs(user_email, created_at);

      -- Table 2: AI Rate Limits (per-user daily limits)
      CREATE TABLE IF NOT EXISTS ai_rate_limits (
        id SERIAL PRIMARY KEY,
        user_email VARCHAR(255) NOT NULL,
        feature VARCHAR(100) NOT NULL,
        request_count INTEGER DEFAULT 0,
        limit_per_day INTEGER DEFAULT 10,
        reset_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (user_email, feature, reset_at)
      );

      CREATE INDEX IF NOT EXISTS idx_ai_rate_limits_user_feature ON ai_rate_limits(user_email, feature);
      CREATE INDEX IF NOT EXISTS idx_ai_rate_limits_reset_at ON ai_rate_limits(reset_at);

      -- Table 3: AI Analysis Cache (cache analysis results)
      CREATE TABLE IF NOT EXISTS ai_analysis_cache (
        id SERIAL PRIMARY KEY,
        cache_key VARCHAR(255) NOT NULL UNIQUE,
        analysis_data JSONB NOT NULL,
        metadata JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP NOT NULL,
        hit_count INTEGER DEFAULT 0,
        last_accessed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_ai_analysis_cache_key ON ai_analysis_cache(cache_key);
      CREATE INDEX IF NOT EXISTS idx_ai_analysis_cache_expires_at ON ai_analysis_cache(expires_at);
      CREATE INDEX IF NOT EXISTS idx_ai_analysis_cache_created_at ON ai_analysis_cache(created_at);

      -- Function: Auto-delete expired cache entries
      CREATE OR REPLACE FUNCTION delete_expired_ai_cache()
      RETURNS void AS $$
      BEGIN
        DELETE FROM ai_analysis_cache WHERE expires_at < NOW();
      END;
      $$ LANGUAGE plpgsql;

      -- View: Daily cost summary
      CREATE OR REPLACE VIEW ai_daily_cost_summary AS
      SELECT 
        DATE(created_at) as date,
        user_email,
        feature,
        model,
        COUNT(*) as request_count,
        SUM(total_tokens) as total_tokens,
        SUM(estimated_cost) as total_cost,
        AVG(response_time_ms) as avg_response_time_ms,
        SUM(CASE WHEN success THEN 1 ELSE 0 END) as success_count,
        SUM(CASE WHEN NOT success THEN 1 ELSE 0 END) as error_count
      FROM ai_usage_logs
      GROUP BY DATE(created_at), user_email, feature, model
      ORDER BY date DESC, total_cost DESC;

      -- View: User rate limit status
      CREATE OR REPLACE VIEW ai_user_rate_limit_status AS
      SELECT 
        user_email,
        feature,
        request_count,
        limit_per_day,
        (limit_per_day - request_count) as remaining,
        ROUND((request_count::DECIMAL / limit_per_day * 100), 2) as usage_percentage,
        reset_at,
        CASE 
          WHEN request_count >= limit_per_day THEN 'EXCEEDED'
          WHEN request_count >= limit_per_day * 0.8 THEN 'WARNING'
          ELSE 'OK'
        END as status
      FROM ai_rate_limits
      WHERE reset_at > NOW()
      ORDER BY usage_percentage DESC;

      -- View: Cache statistics
      CREATE OR REPLACE VIEW ai_cache_statistics AS
      SELECT 
        COUNT(*) as total_entries,
        COUNT(CASE WHEN expires_at > NOW() THEN 1 END) as active_entries,
        COUNT(CASE WHEN expires_at <= NOW() THEN 1 END) as expired_entries,
        SUM(hit_count) as total_hits,
        AVG(hit_count) as avg_hits_per_entry,
        ROUND(AVG(EXTRACT(EPOCH FROM (expires_at - created_at)) / 3600), 2) as avg_ttl_hours
      FROM ai_analysis_cache;
    `,
  },
  {
    name: 'V90_app_notifications',
    version: 90,
    sql: `
      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        recipient_email VARCHAR(255) NOT NULL,
        title VARCHAR(255) NOT NULL,
        content TEXT NOT NULL,
        type VARCHAR(50) NOT NULL,
        link VARCHAR(255),
        is_read BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        read_at TIMESTAMP WITH TIME ZONE
      );
      CREATE INDEX IF NOT EXISTS idx_notifications_recipient_email ON notifications(recipient_email);
      CREATE INDEX IF NOT EXISTS idx_notifications_is_read ON notifications(is_read);
    `,
  },
  {
    name: 'V91_notifications_user_lookup_indexes',
    version: 91,
    sql: `
      CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created_at
      ON notifications(recipient_email, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_notifications_unread_by_recipient
      ON notifications(recipient_email)
      WHERE is_read = FALSE;
    `,
  },
  {
    name: 'V92_truyenthong_read_indexes',
    version: 92,
    sql: `
      CREATE INDEX IF NOT EXISTS idx_communications_status_created
      ON communications(status, created_at DESC, id DESC);

      CREATE INDEX IF NOT EXISTS idx_communications_status_views
      ON communications(status, view_count DESC, id DESC);

      CREATE INDEX IF NOT EXISTS idx_communications_related_posts
      ON communications(post_type, status, created_at DESC, id DESC);
    `,
  },
  {
    name: 'V93_work_schedule_range_index',
    version: 93,
    sql: `
      CREATE INDEX IF NOT EXISTS idx_dangky_lich_lam_date_time
      ON dangky_lich_lam(ngay, gio_bat_dau, gio_ket_thuc);
    `,
  },
  {
    name: 'V94_backfill_communication_notifications',
    version: 94,
    sql: `
      WITH active_recipients AS (
        SELECT LOWER(TRIM(email)) AS recipient_email
        FROM app_users
        WHERE is_active IS TRUE
          AND NULLIF(TRIM(email), '') IS NOT NULL

        UNION

        SELECT LOWER(
          TRIM(
            COALESCE(
              NULLIF(TRIM(work_email), ''),
              NULLIF(TRIM("Work email"), '')
            )
          )
        ) AS recipient_email
        FROM teachers
        WHERE LOWER(
          TRIM(
            COALESCE(
              NULLIF(TRIM(status), ''),
              NULLIF(TRIM("Status"), ''),
              'active'
            )
          )
        ) NOT IN ('deactive', 'inactive', 'disabled')
      )
      INSERT INTO notifications (
        recipient_email,
        title,
        content,
        type,
        link,
        is_read,
        created_at
      )
      SELECT
        recipients.recipient_email,
        'Bài viết mới: ' || communications.title,
        COALESCE(communications.description, communications.title),
        'communication',
        '/user/truyenthong/' || communications.slug,
        FALSE,
        COALESCE(communications.published_at, communications.created_at, NOW())
      FROM active_recipients recipients
      CROSS JOIN communications
      WHERE recipients.recipient_email IS NOT NULL
        AND POSITION('@' IN recipients.recipient_email) > 1
        AND communications.status = 'published'
        AND COALESCE(communications.published_at, communications.created_at)
          >= NOW() - INTERVAL '180 days'
        AND NOT EXISTS (
          SELECT 1
          FROM notifications existing
          WHERE LOWER(TRIM(existing.recipient_email)) = recipients.recipient_email
            AND existing.type = 'communication'
            AND existing.link = '/user/truyenthong/' || communications.slug
        );
    `,
  },
  {
    name: 'V95_exam_notification_dispatch',
    version: 95,
    sql: `
      ALTER TABLE notifications
      ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(255);

      CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_recipient_dedupe
      ON notifications (LOWER(TRIM(recipient_email)), dedupe_key)
      WHERE dedupe_key IS NOT NULL;

      CREATE TABLE IF NOT EXISTS notification_dispatch_state (
        job_name VARCHAR(100) PRIMARY KEY,
        last_processed_at TIMESTAMP WITH TIME ZONE NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      INSERT INTO notification_dispatch_state (job_name, last_processed_at)
      VALUES ('exam_schedule_notifications', CURRENT_TIMESTAMP)
      ON CONFLICT (job_name) DO NOTHING;
    `,
  },
  {
    name: 'V96_email_monitoring',
    version: 96,
    sql: `
      CREATE TABLE IF NOT EXISTS email_delivery_logs (
        id BIGSERIAL PRIMARY KEY,
        status VARCHAR(20) NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
        sender_email VARCHAR(255),
        to_recipients TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        cc_recipients TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        recipient_count INTEGER NOT NULL DEFAULT 0 CHECK (recipient_count >= 0),
        subject TEXT NOT NULL DEFAULT '',
        email_type VARCHAR(120) NOT NULL DEFAULT 'unknown',
        source VARCHAR(255) NOT NULL DEFAULT 'unknown',
        duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
        provider_message_id VARCHAR(500),
        smtp_response TEXT,
        error_code VARCHAR(100),
        error_category VARCHAR(50),
        error_message TEXT,
        response_code INTEGER,
        retryable BOOLEAN NOT NULL DEFAULT FALSE,
        metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_created_at
        ON email_delivery_logs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_status_created_at
        ON email_delivery_logs(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_error_category_created_at
        ON email_delivery_logs(error_category, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_email_type_created_at
        ON email_delivery_logs(email_type, created_at DESC);

      CREATE TABLE IF NOT EXISTS email_monitor_settings (
        id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        daily_message_limit INTEGER NOT NULL DEFAULT 2000 CHECK (daily_message_limit > 0),
        daily_recipient_limit INTEGER NOT NULL DEFAULT 10000 CHECK (daily_recipient_limit > 0),
        warning_threshold_percent NUMERIC(5, 2) NOT NULL DEFAULT 80
          CHECK (warning_threshold_percent > 0 AND warning_threshold_percent <= 100),
        latency_warning_ms INTEGER NOT NULL DEFAULT 5000 CHECK (latency_warning_ms > 0),
        failure_rate_warning_percent NUMERIC(5, 2) NOT NULL DEFAULT 5
          CHECK (failure_rate_warning_percent > 0 AND failure_rate_warning_percent <= 100),
        retention_days INTEGER NOT NULL DEFAULT 90 CHECK (retention_days BETWEEN 7 AND 730),
        updated_by_email VARCHAR(255),
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      INSERT INTO email_monitor_settings (id)
      VALUES (1)
      ON CONFLICT (id) DO NOTHING;
    `,
  },
  {
    name: 'V97_multi_email_accounts',
    version: 97,
    sql: `
      CREATE TABLE IF NOT EXISTS email_sender_accounts (
        id BIGSERIAL PRIMARY KEY,
        account_key VARCHAR(120) NOT NULL UNIQUE,
        email VARCHAR(255) NOT NULL,
        display_name VARCHAR(255) NOT NULL DEFAULT 'TPS Teaching',
        source VARCHAR(20) NOT NULL CHECK (source IN ('env', 'database')),
        encrypted_app_password TEXT,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        daily_to_limit INTEGER NOT NULL DEFAULT 2000 CHECK (daily_to_limit > 0),
        daily_cc_limit INTEGER NOT NULL DEFAULT 2000 CHECK (daily_cc_limit > 0),
        sort_order INTEGER NOT NULL DEFAULT 0,
        last_selected_at TIMESTAMP WITH TIME ZONE,
        last_verified_at TIMESTAMP WITH TIME ZONE,
        last_verify_ok BOOLEAN,
        last_verify_error TEXT,
        created_by_email VARCHAR(255),
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE UNIQUE INDEX IF NOT EXISTS uq_email_sender_accounts_email
        ON email_sender_accounts (LOWER(email));
      CREATE INDEX IF NOT EXISTS idx_email_sender_accounts_active_order
        ON email_sender_accounts (is_active, sort_order, id);

      CREATE TABLE IF NOT EXISTS email_sender_routing_state (
        id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        last_account_id BIGINT REFERENCES email_sender_accounts(id) ON DELETE SET NULL,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      INSERT INTO email_sender_routing_state (id)
      VALUES (1)
      ON CONFLICT (id) DO NOTHING;

      ALTER TABLE email_delivery_logs
        ADD COLUMN IF NOT EXISTS sender_account_id BIGINT
          REFERENCES email_sender_accounts(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS to_recipient_count INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS cc_recipient_count INTEGER NOT NULL DEFAULT 0;

      UPDATE email_delivery_logs
      SET
        to_recipient_count = COALESCE(array_length(to_recipients, 1), 0),
        cc_recipient_count = COALESCE(array_length(cc_recipients, 1), 0)
      WHERE to_recipient_count = 0
        AND cc_recipient_count = 0;

      CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_sender_created_at
        ON email_delivery_logs(sender_account_id, created_at DESC);

      ALTER TABLE email_monitor_settings
        ADD COLUMN IF NOT EXISTS default_to_limit INTEGER NOT NULL DEFAULT 2000
          CHECK (default_to_limit > 0),
        ADD COLUMN IF NOT EXISTS default_cc_limit INTEGER NOT NULL DEFAULT 2000
          CHECK (default_cc_limit > 0);
    `,
  },
  {
    name: 'V98_teacher_monthly_honors',
    version: 98,
    sql: `
      CREATE TABLE IF NOT EXISTS teacher_monthly_honors (
        id SERIAL PRIMARY KEY,
        stt INTEGER,
        full_name VARCHAR(255) NOT NULL,
        email VARCHAR(255),
        khoi_day VARCHAR(100),
        co_so VARCHAR(255),
        thang VARCHAR(20) NOT NULL,
        so_case INTEGER DEFAULT 0,
        so_hoc_sinh INTEGER DEFAULT 0,
        ti_le NUMERIC(5,2) DEFAULT 0,
        loai VARCHAR(100),
        thuong_cr NUMERIC(15,2) DEFAULT 0,
        avatar_url TEXT,
        imported_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        imported_by VARCHAR(255),
        UNIQUE(email, thang)
      );
      CREATE INDEX IF NOT EXISTS idx_teacher_monthly_honors_thang
        ON teacher_monthly_honors(thang, stt ASC);
      CREATE INDEX IF NOT EXISTS idx_teacher_monthly_honors_email
        ON teacher_monthly_honors(email);
    `,
  },
  {
    name: 'V99_add_avatar_url_to_app_users',
    version: 99,
    sql: `
      ALTER TABLE app_users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
    `,
  },
  {
    name: 'V100_exam_feedback_reviews',
    version: 100,
    sql: `
      CREATE TABLE IF NOT EXISTS exam_feedback_reviews (
        id BIGSERIAL PRIMARY KEY,
        result_id INTEGER NOT NULL UNIQUE
          REFERENCES chuyen_sau_results(id) ON DELETE CASCADE,
        set_id INTEGER
          REFERENCES chuyen_sau_bode(id) ON DELETE SET NULL,
        set_code VARCHAR(100),
        set_name VARCHAR(500),
        subject_code VARCHAR(100),
        subject_name VARCHAR(500),
        reviewer_email VARCHAR(255) NOT NULL,
        reviewer_code VARCHAR(100),
        reviewer_name VARCHAR(255),
        rating SMALLINT CHECK (rating BETWEEN 1 AND 5),
        system_comment TEXT,
        subject_comment TEXT,
        status VARCHAR(20) NOT NULL DEFAULT 'new'
          CHECK (status IN ('new', 'in_progress', 'done')),
        handled_by_email VARCHAR(255),
        handled_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT ck_exam_feedback_has_content CHECK (
          rating IS NOT NULL
          OR LENGTH(BTRIM(COALESCE(system_comment, ''))) > 0
          OR LENGTH(BTRIM(COALESCE(subject_comment, ''))) > 0
        )
      );

      CREATE TABLE IF NOT EXISTS exam_feedback_review_questions (
        id BIGSERIAL PRIMARY KEY,
        review_id BIGINT NOT NULL
          REFERENCES exam_feedback_reviews(id) ON DELETE CASCADE,
        question_id INTEGER
          REFERENCES chuyen_sau_cauhoi(id) ON DELETE SET NULL,
        question_order INTEGER,
        question_text_snapshot TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(review_id, question_id)
      );

      CREATE INDEX IF NOT EXISTS idx_exam_feedback_reviews_set_id
        ON exam_feedback_reviews(set_id);
      CREATE INDEX IF NOT EXISTS idx_exam_feedback_reviews_subject_code
        ON exam_feedback_reviews(subject_code);
      CREATE INDEX IF NOT EXISTS idx_exam_feedback_reviews_status_created_at
        ON exam_feedback_reviews(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_exam_feedback_reviews_created_at
        ON exam_feedback_reviews(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_exam_feedback_review_questions_question
        ON exam_feedback_review_questions(question_id);

      DROP TRIGGER IF EXISTS trg_exam_feedback_reviews_updated_at
        ON exam_feedback_reviews;
      CREATE TRIGGER trg_exam_feedback_reviews_updated_at
      BEFORE UPDATE ON exam_feedback_reviews
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V101_push_subscriptions',
    version: 101,
    sql: `
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id BIGSERIAL PRIMARY KEY,
        recipient_email VARCHAR(255) NOT NULL,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth_secret TEXT NOT NULL,
        user_agent TEXT,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_success_at TIMESTAMP WITH TIME ZONE
      );

      CREATE INDEX IF NOT EXISTS idx_push_subscriptions_recipient_email
        ON push_subscriptions(LOWER(recipient_email));

      DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at
        ON push_subscriptions;
      CREATE TRIGGER trg_push_subscriptions_updated_at
      BEFORE UPDATE ON push_subscriptions
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V102_trang_phuc_mascot',
    version: 102,
    sql: `
      CREATE TABLE IF NOT EXISTS trang_phuc_mascot (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        country_code TEXT NOT NULL,
        flag_code TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        colors JSONB NOT NULL DEFAULT '[]'::jsonb,
        frames INTEGER NOT NULL DEFAULT 25,
        status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('draft', 'ready')),
        available BOOLEAN NOT NULL DEFAULT true,
        tag TEXT DEFAULT 'new',
        color TEXT NOT NULL DEFAULT '#a1001f',
        bg_color TEXT NOT NULL DEFAULT '#fff5f5',
        static_mode BOOLEAN NOT NULL DEFAULT true,
        preview_static TEXT,
        sprite_base TEXT,
        preview_frames JSONB,
        jump_frames JSONB,
        wave_frames JSONB,
        sort_order INTEGER NOT NULL DEFAULT 100,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_trang_phuc_mascot_status_order
        ON trang_phuc_mascot(status, available, sort_order, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_trang_phuc_mascot_country_code
        ON trang_phuc_mascot(country_code);

      INSERT INTO trang_phuc_mascot
        (id, name, country_code, flag_code, slug, colors, frames, status, available, tag, color, bg_color, static_mode, preview_static, sprite_base, sort_order)
      VALUES
        ('mascot-vn', 'Việt Nam', 'VN', 'vn', 'mascot-vn', '["#da251d", "#ffde00", "#b91c1c"]'::jsonb, 25, 'ready', true, 'new', '#dc2626', '#fff5f5', true, '/mascot/mascot-vn.png', '/mascot/mascot-vn-sheet.png', 10),
        ('mascot-bdn', 'Bồ Đào Nha', 'PT', 'pt', 'mascot-bdn', '["#006847", "#ffcc00", "#ce1126"]'::jsonb, 25, 'ready', true, 'new', '#16a34a', '#fff5f5', true, '/mascot/mascot-bdn.png', '/mascot/mascot-bdn-sheet.png', 20),
        ('mascot-bz', 'Brazil', 'BR', 'br', 'mascot-bz', '["#009b3a", "#ffdf00", "#002776"]'::jsonb, 25, 'ready', true, 'new', '#eab308', '#fff5f5', true, '/mascot/mascot-bz.png', '/mascot/mascot-bz-sheet.png', 30),
        ('mascot-phap', 'Pháp', 'FR', 'fr', 'mascot-phap', '["#0055a4", "#ffffff", "#ef4135"]'::jsonb, 25, 'ready', true, 'new', '#2563eb', '#fff5f5', true, '/mascot/mascot-phap.png', '/mascot/mascot-phap-sheet.png', 40),
        ('mascot-argen', 'Argentina', 'AR', 'ar', 'mascot-argen', '["#74acdf", "#ffffff", "#f6b40e"]'::jsonb, 25, 'ready', true, 'new', '#38bdf8', '#fff5f5', true, '/mascot/mascot-argen.png', '/mascot/mascot-argen-sheet.png', 50)
      ON CONFLICT (id) DO NOTHING;

      DROP TRIGGER IF EXISTS trg_trang_phuc_mascot_updated_at
        ON trang_phuc_mascot;
      CREATE TRIGGER trg_trang_phuc_mascot_updated_at
      BEFORE UPDATE ON trang_phuc_mascot
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V103_hr_candidate_pedagogy_certificate_url',
    version: 103,
    sql: `
      ALTER TABLE hr_candidates
      ADD COLUMN IF NOT EXISTS pedagogy_certificate_url TEXT;
    `,
  },
  {
    name: 'V104_check_cong_feedback_workflow',
    version: 104,
    sql: `
      CREATE TABLE IF NOT EXISTS check_cong_feedback_settings (
        id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        is_open BOOLEAN NOT NULL DEFAULT FALSE,
        opens_at TIMESTAMP WITH TIME ZONE,
        closes_at TIMESTAMP WITH TIME ZONE,
        updated_by_email VARCHAR(255),
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      INSERT INTO check_cong_feedback_settings (id)
      VALUES (1)
      ON CONFLICT (id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS check_cong_feedbacks (
        id BIGSERIAL PRIMARY KEY,
        check_key VARCHAR(80) NOT NULL,
        teacher_email VARCHAR(255) NOT NULL,
        teacher_name VARCHAR(255),
        username VARCHAR(100),
        centre VARCHAR(100),
        work_type VARCHAR(50),
        class_name TEXT,
        course TEXT,
        course_line TEXT,
        role_type VARCHAR(100),
        slot_time TEXT,
        status_snapshot VARCHAR(50),
        student_count INTEGER,
        slot_duration NUMERIC(8,2),
        effective_duration NUMERIC(8,2),
        feedback_content TEXT NOT NULL,
        feedback_status VARCHAR(20) NOT NULL DEFAULT 'pending'
          CHECK (feedback_status IN ('pending', 'approved', 'rejected')),
        reviewer_email VARCHAR(255),
        reviewer_note TEXT,
        reviewed_at TIMESTAMP WITH TIME ZONE,
        exported_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(check_key, teacher_email)
      );

      CREATE INDEX IF NOT EXISTS idx_check_cong_feedbacks_status_created
        ON check_cong_feedbacks(feedback_status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_check_cong_feedbacks_teacher
        ON check_cong_feedbacks(LOWER(teacher_email), created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_check_cong_feedbacks_check_key
        ON check_cong_feedbacks(check_key);

      DROP TRIGGER IF EXISTS trg_check_cong_feedback_settings_updated_at
        ON check_cong_feedback_settings;
      CREATE TRIGGER trg_check_cong_feedback_settings_updated_at
      BEFORE UPDATE ON check_cong_feedback_settings
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();

      DROP TRIGGER IF EXISTS trg_check_cong_feedbacks_updated_at
        ON check_cong_feedbacks;
      CREATE TRIGGER trg_check_cong_feedbacks_updated_at
      BEFORE UPDATE ON check_cong_feedbacks
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V105_quan_ly_qc',
    version: 105,
    sql: `
      CREATE TABLE IF NOT EXISTS quan_ly_qc (
        id BIGSERIAL PRIMARY KEY,
        template_key VARCHAR(80) NOT NULL,
        template_title VARCHAR(255) NOT NULL,
        sheet_name VARCHAR(255),
        class_lms_id VARCHAR(120) NOT NULL,
        class_code VARCHAR(255),
        class_name VARCHAR(500) NOT NULL,
        center_lms_id VARCHAR(120),
        center_name VARCHAR(255) NOT NULL,
        teacher_name VARCHAR(500),
        teacher_lms_id VARCHAR(120),
        teacher_username VARCHAR(255),
        teacher_code VARCHAR(120),
        teacher_email VARCHAR(255),
        teacher_rank VARCHAR(100),
        assistant_name VARCHAR(255),
        student_count INTEGER NOT NULL DEFAULT 0 CHECK (student_count >= 0),
        session_lms_id VARCHAR(120),
        session_index INTEGER,
        session_date TIMESTAMP WITH TIME ZONE,
        session_start_time TIMESTAMP WITH TIME ZONE,
        session_end_time TIMESTAMP WITH TIME ZONE,
        course_name VARCHAR(255),
        course_line_name VARCHAR(255),
        criteria_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
        answers JSONB NOT NULL DEFAULT '[]'::jsonb,
        total_score NUMERIC(8,2) NOT NULL DEFAULT 0,
        max_score NUMERIC(8,2) NOT NULL DEFAULT 0,
        raw_total_score NUMERIC(8,2),
        raw_max_score NUMERIC(8,2),
        result_label VARCHAR(50),
        general_note TEXT,
        class_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
        signed BOOLEAN NOT NULL DEFAULT FALSE,
        signed_by_email VARCHAR(255),
        signed_at TIMESTAMP WITH TIME ZONE,
        created_by_email VARCHAR(255) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_quan_ly_qc_created_at
        ON quan_ly_qc(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_quan_ly_qc_created_by
        ON quan_ly_qc(LOWER(created_by_email), created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_quan_ly_qc_class_lms
        ON quan_ly_qc(class_lms_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_quan_ly_qc_center
        ON quan_ly_qc(LOWER(center_name), created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_quan_ly_qc_template
        ON quan_ly_qc(template_key, created_at DESC);

      DROP TRIGGER IF EXISTS trg_quan_ly_qc_updated_at
        ON quan_ly_qc;
      CREATE TRIGGER trg_quan_ly_qc_updated_at
      BEFORE UPDATE ON quan_ly_qc
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();

      INSERT INTO app_screens (route_path, label, group_name, sort_order, description, is_active)
      VALUES (
        '/admin/quan-ly-qc',
        'Quản Lý Kiểm Tra Chất Lượng',
        'Quản lý Giáo viên & Vận hành',
        24,
        'Tạo và lưu phiếu QC lớp học/giáo viên theo mẫu Google Sheet',
        true
      )
      ON CONFLICT (route_path) DO UPDATE SET
        label = EXCLUDED.label,
        group_name = EXCLUDED.group_name,
        description = EXCLUDED.description,
        is_active = true;

      INSERT INTO app_permissions (user_id, route_path, can_access)
      SELECT u.id, '/admin/quan-ly-qc', true
      FROM app_users u
      WHERE u.role IN ('super_admin', 'admin', 'manager')
      ON CONFLICT (user_id, route_path) DO UPDATE SET can_access = true;

      DO $$
      BEGIN
        IF to_regclass('public.roles') IS NOT NULL AND to_regclass('public.role_permissions') IS NOT NULL THEN
          INSERT INTO role_permissions (role_code, route_path)
          SELECT r.role_code, '/admin/quan-ly-qc'
          FROM roles r
          WHERE r.role_code IN ('AD', 'TM', 'TC', 'TE', 'LEAD')
          ON CONFLICT DO NOTHING;
        END IF;
      END $$;
    `,
  },
  {
    name: 'V106_portfolios',
    version: 106,
    sql: `
      CREATE TABLE IF NOT EXISTS portfolios (
        id SERIAL PRIMARY KEY,
        student_lms_id VARCHAR(50) NOT NULL,
        class_lms_id VARCHAR(50) NOT NULL,
        student_name VARCHAR(255) NOT NULL,
        class_name VARCHAR(255),
        centre_name VARCHAR(255),
        course_name VARCHAR(255),
        public_slug VARCHAR(255) UNIQUE,
        status VARCHAR(20) DEFAULT 'draft',
        data JSONB DEFAULT '{}',
        created_by VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(student_lms_id, class_lms_id)
      );

      CREATE INDEX IF NOT EXISTS idx_portfolios_class_lms_id
        ON portfolios(class_lms_id);
      CREATE INDEX IF NOT EXISTS idx_portfolios_student_lms_id
        ON portfolios(student_lms_id);
      CREATE INDEX IF NOT EXISTS idx_portfolios_status
        ON portfolios(status);

      DROP TRIGGER IF EXISTS trg_portfolios_updated_at ON portfolios;
      CREATE TRIGGER trg_portfolios_updated_at
      BEFORE UPDATE ON portfolios
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V107_portfolios_drop_student_id_not_null',
    version: 107,
    sql: `
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'portfolios' AND column_name = 'student_id'
        ) THEN
          ALTER TABLE portfolios ALTER COLUMN student_id DROP NOT NULL;
        END IF;

        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'portfolios' AND column_name = 'class_id'
        ) THEN
          ALTER TABLE portfolios ALTER COLUMN class_id DROP NOT NULL;
        END IF;
      END $$;
    `,
  },
  {
    name: 'V108_quan_ly_qc_teacher_account_and_scaled_score',
    version: 108,
    sql: `
      ALTER TABLE quan_ly_qc
        ADD COLUMN IF NOT EXISTS teacher_lms_id VARCHAR(120),
        ADD COLUMN IF NOT EXISTS teacher_username VARCHAR(255),
        ADD COLUMN IF NOT EXISTS teacher_code VARCHAR(120),
        ADD COLUMN IF NOT EXISTS teacher_email VARCHAR(255),
        ADD COLUMN IF NOT EXISTS raw_total_score NUMERIC(8,2),
        ADD COLUMN IF NOT EXISTS raw_max_score NUMERIC(8,2);
    `,
  },
  {
    name: 'V109_k12_leader_documents',
    version: 109,
    sql: `
      CREATE TABLE IF NOT EXISTS k12_leader_documents (
        id SERIAL PRIMARY KEY,
        slug VARCHAR(400) NOT NULL UNIQUE,
        title VARCHAR(500) NOT NULL,
        relative_path VARCHAR(600) NOT NULL UNIQUE,
        content TEXT NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
        sort_order INTEGER NOT NULL DEFAULT 0,
        topic VARCHAR(255),
        excerpt TEXT,
        cover_image_url TEXT,
        type VARCHAR(20) NOT NULL DEFAULT 'article' CHECK (type IN ('section', 'article')),
        section_id INTEGER,
        parent_id INTEGER,
        content_format VARCHAR(20) NOT NULL DEFAULT 'html' CHECK (content_format IN ('html', 'json')),
        created_by_email VARCHAR(255),
        updated_by_email VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_k12_leader_documents_status ON k12_leader_documents(status);
      CREATE INDEX IF NOT EXISTS idx_k12_leader_documents_sort_order ON k12_leader_documents(sort_order);
      CREATE INDEX IF NOT EXISTS idx_k12_leader_documents_type ON k12_leader_documents(type);
      CREATE INDEX IF NOT EXISTS idx_k12_leader_documents_section_id ON k12_leader_documents(section_id);
      CREATE INDEX IF NOT EXISTS idx_k12_leader_documents_parent_id ON k12_leader_documents(parent_id);

      CREATE TABLE IF NOT EXISTS k12_leader_publish_snapshots (
        id SERIAL PRIMARY KEY,
        snapshot_data JSONB NOT NULL,
        document_count INTEGER NOT NULL DEFAULT 0,
        created_by_email VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_k12_leader_publish_snapshots_created_at 
        ON k12_leader_publish_snapshots(created_at DESC);
    `,
  },
  {
    name: 'V110_communications_thumbnail_position_text',
    version: 110,
    sql: `
      ALTER TABLE communications
        ADD COLUMN IF NOT EXISTS thumbnail_position TEXT DEFAULT '50% 50%';
      ALTER TABLE communications
        ALTER COLUMN thumbnail_position TYPE TEXT;
    `,
  },
  {
    name: 'V111_portfolio_role_permissions',
    version: 111,
    sql: `
      DO $$
      DECLARE
        allowed_roles text[] := ARRAY['TEGL', 'TEGL+', 'TM', 'CL', 'RL', 'AL', 'LEAD', 'TE', 'TC'];
        portfolio_routes text[] := ARRAY['/admin/portfolio', '/admin/kiem-soat-spck'];
      BEGIN
        IF to_regclass('public.roles') IS NOT NULL AND to_regclass('public.role_permissions') IS NOT NULL THEN
          DELETE FROM role_permissions
          WHERE route_path = ANY(portfolio_routes)
            AND NOT (role_code = ANY(allowed_roles));

          INSERT INTO role_permissions (role_code, route_path)
          SELECT r.role_code, route_path
          FROM roles r
          CROSS JOIN unnest(portfolio_routes) AS route_path
          WHERE r.role_code = ANY(allowed_roles)
          ON CONFLICT DO NOTHING;
        END IF;
      END $$;
    `,
  },
  {
    name: 'V112_check_cong_import_files',
    version: 112,
    sql: `
      CREATE TABLE IF NOT EXISTS check_cong_import_files (
        id BIGSERIAL PRIMARY KEY,
        period_month VARCHAR(7) NOT NULL CHECK (period_month ~ '^[0-9]{4}-[0-9]{2}$'),
        original_file_name TEXT NOT NULL,
        original_file_type VARCHAR(20) NOT NULL DEFAULT 'csv'
          CHECK (original_file_type IN ('csv', 'excel')),
        sheet_name TEXT,
        s3_bucket TEXT NOT NULL,
        s3_key TEXT NOT NULL,
        file_size BIGINT NOT NULL DEFAULT 0,
        record_count INTEGER NOT NULL DEFAULT 0,
        content_sha256 VARCHAR(64) NOT NULL,
        uploaded_by_email VARCHAR(255),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        activated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE check_cong_import_files
        ADD COLUMN IF NOT EXISTS sheet_name TEXT,
        ADD COLUMN IF NOT EXISTS uploaded_by_email VARCHAR(255),
        ADD COLUMN IF NOT EXISTS activated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP;

      CREATE INDEX IF NOT EXISTS idx_check_cong_import_files_period_active
        ON check_cong_import_files(period_month, is_active, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_check_cong_import_files_created
        ON check_cong_import_files(created_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_check_cong_import_active_month
        ON check_cong_import_files(period_month)
        WHERE is_active IS TRUE;
    `,
  },
  {
    name: 'V113_facility_evaluations',
    version: 113,
    sql: `
      CREATE TABLE IF NOT EXISTS facility_evaluations (
        id BIGSERIAL PRIMARY KEY,
        form_month VARCHAR(7) NOT NULL CHECK (form_month ~ '^[0-9]{4}-[0-9]{2}$'),
        center_id INTEGER REFERENCES centers(id) ON DELETE SET NULL,
        center_name VARCHAR(255) NOT NULL,
        center_short_code VARCHAR(50),
        center_region VARCHAR(100),
        recipient_id VARCHAR(255),
        recipient_name VARCHAR(255) NOT NULL,
        recipient_email VARCHAR(255),
        recipient_role_code VARCHAR(20) NOT NULL,
        recipient_role_name VARCHAR(255),
        leader_code VARCHAR(50) NOT NULL,
        leader_name VARCHAR(255) NOT NULL,
        leader_email VARCHAR(255),
        leader_role_code VARCHAR(20) NOT NULL,
        leader_role_name VARCHAR(255),
        criterion_1_raw SMALLINT NOT NULL CHECK (criterion_1_raw BETWEEN 1 AND 5),
        criterion_1_score NUMERIC(4,1) NOT NULL CHECK (criterion_1_score BETWEEN 0 AND 10),
        criterion_2_raw SMALLINT NOT NULL CHECK (criterion_2_raw BETWEEN 1 AND 5),
        criterion_2_score NUMERIC(4,1) NOT NULL CHECK (criterion_2_score BETWEEN 0 AND 10),
        criterion_3_raw SMALLINT NOT NULL CHECK (criterion_3_raw BETWEEN 1 AND 5),
        criterion_3_score NUMERIC(4,1) NOT NULL CHECK (criterion_3_score BETWEEN 0 AND 10),
        criterion_4_raw SMALLINT NOT NULL CHECK (criterion_4_raw BETWEEN 1 AND 5),
        criterion_4_score NUMERIC(4,1) NOT NULL CHECK (criterion_4_score BETWEEN 0 AND 10),
        criterion_5_raw SMALLINT NOT NULL CHECK (criterion_5_raw BETWEEN 1 AND 5),
        criterion_5_score NUMERIC(4,1) NOT NULL CHECK (criterion_5_score BETWEEN 0 AND 10),
        total_score NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (total_score BETWEEN 0 AND 10),
        improvement_note TEXT NOT NULL,
        answers JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_by_email VARCHAR(255) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_facility_evaluations_month_created
        ON facility_evaluations(form_month, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_facility_evaluations_center_month
        ON facility_evaluations(center_id, form_month, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_facility_evaluations_leader_month
        ON facility_evaluations(LOWER(leader_email), form_month, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_facility_evaluations_created_by
        ON facility_evaluations(LOWER(created_by_email), created_at DESC);

      DROP TRIGGER IF EXISTS trg_facility_evaluations_updated_at
        ON facility_evaluations;
      CREATE TRIGGER trg_facility_evaluations_updated_at
      BEFORE UPDATE ON facility_evaluations
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();

      DO $$
      BEGIN
        IF to_regclass('public.roles') IS NOT NULL AND to_regclass('public.role_permissions') IS NOT NULL THEN
          INSERT INTO role_permissions (role_code, route_path)
          SELECT r.role_code, '/admin/quan-ly-qc'
          FROM roles r
          WHERE r.role_code IN ('TEGL', 'TM', 'K12')
          ON CONFLICT DO NOTHING;
        END IF;
      END $$;
    `,
  },
  {
    name: 'V114_facility_evaluation_forms',
    version: 114,
    sql: `
      CREATE TABLE IF NOT EXISTS facility_evaluation_forms (
        id BIGSERIAL PRIMARY KEY,
        form_month VARCHAR(7) NOT NULL CHECK (form_month ~ '^[0-9]{4}-[0-9]{2}$'),
        public_token VARCHAR(96) NOT NULL UNIQUE,
        created_by_email VARCHAR(255) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_facility_evaluation_forms_active_month
        ON facility_evaluation_forms(form_month)
        WHERE is_active = true;

      CREATE INDEX IF NOT EXISTS idx_facility_evaluation_forms_token
        ON facility_evaluation_forms(public_token)
        WHERE is_active = true;

      DROP TRIGGER IF EXISTS trg_facility_evaluation_forms_updated_at
        ON facility_evaluation_forms;
      CREATE TRIGGER trg_facility_evaluation_forms_updated_at
      BEFORE UPDATE ON facility_evaluation_forms
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V115_teacher_evaluation_screen',
    version: 115,
    sql: `
      INSERT INTO app_screens (route_path, label, group_name, sort_order, description, is_active)
      VALUES (
        '/admin/phieu-danh-gia-giao-vien',
        'Phiếu đánh giá giáo viên',
        'Quản lý Giáo viên & Vận hành',
        25,
        'Theo dõi phiếu LMS, Google Forms và Teacher Point tại buổi 4/8',
        true
      )
      ON CONFLICT (route_path) DO UPDATE SET
        label = EXCLUDED.label,
        group_name = EXCLUDED.group_name,
        sort_order = EXCLUDED.sort_order,
        description = EXCLUDED.description,
        is_active = true;

      -- Screen catalog only. Grant access explicitly in user management.
    `,
  },
  {
    name: 'V116_spck_tegl_permissions',
    version: 116,
    sql: `
      DO $$
      DECLARE
        allowed_roles text[] := ARRAY['TEGL', 'TEGL+', 'TM', 'AD'];
      BEGIN
        IF to_regclass('public.roles') IS NOT NULL AND to_regclass('public.role_permissions') IS NOT NULL THEN
          DELETE FROM role_permissions
          WHERE route_path = '/admin/kiem-soat-spck'
            AND NOT (role_code = ANY(allowed_roles));

          INSERT INTO role_permissions (role_code, route_path)
          SELECT r.role_code, '/admin/kiem-soat-spck'
          FROM roles r
          WHERE r.role_code = ANY(allowed_roles)
          ON CONFLICT DO NOTHING;
        END IF;
      END $$;
    `,
  },
  {
    name: 'V120_course_grading_criteria',
    version: 120,
    sql: `
      CREATE TABLE IF NOT EXISTS course_grading_criteria (
        id SERIAL PRIMARY KEY,
        course_id VARCHAR(255) NOT NULL,
        course_name VARCHAR(255) NOT NULL,
        course_code VARCHAR(100),
        group_name VARCHAR(255) NOT NULL,
        content TEXT NOT NULL,
        max_score NUMERIC(6, 3) NOT NULL DEFAULT 0.25,
        order_index INTEGER DEFAULT 0,
        created_by VARCHAR(255),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_course_grading_criteria_course_id ON course_grading_criteria(course_id);
      CREATE INDEX IF NOT EXISTS idx_course_grading_criteria_course_name ON course_grading_criteria(course_name);

      CREATE TABLE IF NOT EXISTS student_demo_grades (
        id SERIAL PRIMARY KEY,
        class_id VARCHAR(255) NOT NULL,
        student_id VARCHAR(255) NOT NULL,
        course_id VARCHAR(255) NOT NULL,
        teacher_id VARCHAR(255),
        teacher_email VARCHAR(255),
        criteria_scores JSONB NOT NULL DEFAULT '[]'::jsonb,
        total_score NUMERIC(6, 3) DEFAULT 0,
        max_possible_score NUMERIC(6, 3) DEFAULT 5.0,
        note TEXT,
        graded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_student_demo_grade_class_student UNIQUE (class_id, student_id)
      );

      CREATE INDEX IF NOT EXISTS idx_student_demo_grades_class_student ON student_demo_grades(class_id, student_id);

      INSERT INTO app_screens (route_path, label, group_name, sort_order, description, is_active)
      VALUES (
        '/admin/tieu-chi-cham-diem',
        'Quản lý Tiêu chí Chấm điểm',
        'Quản lý Chuyên môn',
        85,
        'Quản lý bảng tiêu chí chấm điểm buổi demo theo từng khóa học',
        true
      ) ON CONFLICT (route_path) DO NOTHING;

      INSERT INTO role_permissions (role_code, route_path)
      VALUES ('AD', '/admin/tieu-chi-cham-diem')
      ON CONFLICT DO NOTHING;
    `,
  },
  {
    name: 'V121_multi_course_and_common_rubrics',
    version: 121,
    sql: `
      -- 1. Bảng bộ tiêu chí / rubric templates (hỗ trợ cả tiêu chí khóa học và tiêu chí chung)
      CREATE TABLE IF NOT EXISTS grading_rubrics (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        type VARCHAR(50) NOT NULL DEFAULT 'course', -- 'course' (theo khóa) hoặc 'common' (tiêu chí chung)
        description TEXT,
        apply_to_all_courses BOOLEAN DEFAULT false, -- Áp dụng cho tất cả khóa học (đặc biệt cho tiêu chí chung)
        created_by VARCHAR(255),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_grading_rubrics_type ON grading_rubrics(type);

      -- 2. Bảng các mục tiêu chí thuộc bộ rubric
      CREATE TABLE IF NOT EXISTS grading_rubric_items (
        id SERIAL PRIMARY KEY,
        rubric_id INTEGER NOT NULL REFERENCES grading_rubrics(id) ON DELETE CASCADE,
        group_name VARCHAR(255) NOT NULL,
        content TEXT NOT NULL,
        max_score NUMERIC(6, 3) NOT NULL DEFAULT 0.25,
        order_index INTEGER DEFAULT 0,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_grading_rubric_items_rubric_id ON grading_rubric_items(rubric_id);

      -- 3. Bảng liên kết bộ tiêu chí với nhiều khóa học LMS
      CREATE TABLE IF NOT EXISTS grading_rubric_courses (
        id SERIAL PRIMARY KEY,
        rubric_id INTEGER NOT NULL REFERENCES grading_rubrics(id) ON DELETE CASCADE,
        course_id VARCHAR(255) NOT NULL,
        course_name VARCHAR(255) NOT NULL,
        course_code VARCHAR(100),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_grading_rubric_course UNIQUE (rubric_id, course_id)
      );

      CREATE INDEX IF NOT EXISTS idx_grading_rubric_courses_course_id ON grading_rubric_courses(course_id);
      CREATE INDEX IF NOT EXISTS idx_grading_rubric_courses_rubric_id ON grading_rubric_courses(rubric_id);

      -- 4. Chuyển dữ liệu cũ từ course_grading_criteria sang bảng mới (nếu có)
      DO $$
      DECLARE
        r RECORD;
        new_rubric_id INT;
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'course_grading_criteria') THEN
          FOR r IN (SELECT DISTINCT course_id, course_name, course_code FROM course_grading_criteria) LOOP
            IF NOT EXISTS (SELECT 1 FROM grading_rubric_courses WHERE course_id = r.course_id) THEN
              INSERT INTO grading_rubrics (name, type, created_by)
              VALUES ('Tiêu chí demo ' || r.course_name, 'course', 'system')
              RETURNING id INTO new_rubric_id;

              INSERT INTO grading_rubric_courses (rubric_id, course_id, course_name, course_code)
              VALUES (new_rubric_id, r.course_id, r.course_name, r.course_code);

              INSERT INTO grading_rubric_items (rubric_id, group_name, content, max_score, order_index)
              SELECT new_rubric_id, group_name, content, max_score, order_index
              FROM course_grading_criteria
              WHERE course_id = r.course_id;
            END IF;
          END LOOP;
        END IF;
      END $$;
    `,
  },
  {
    name: 'V122_alter_rubric_columns_to_text',
    version: 122,
    sql: `
      ALTER TABLE grading_rubrics ALTER COLUMN name TYPE TEXT;
      ALTER TABLE grading_rubrics ALTER COLUMN type TYPE TEXT;
      ALTER TABLE grading_rubrics ALTER COLUMN created_by TYPE TEXT;
      ALTER TABLE grading_rubric_items ALTER COLUMN group_name TYPE TEXT;
      ALTER TABLE grading_rubric_courses ALTER COLUMN course_id TYPE TEXT;
      ALTER TABLE grading_rubric_courses ALTER COLUMN course_name TYPE TEXT;
      ALTER TABLE grading_rubric_courses ALTER COLUMN course_code TYPE TEXT;
    `,
  },
  {
    name: 'V123_demo_grade_enhancements',
    version: 123,
    sql: `
      ALTER TABLE student_demo_grades ADD COLUMN IF NOT EXISTS project_type TEXT;
      ALTER TABLE student_demo_grades ADD COLUMN IF NOT EXISTS bgk2_note TEXT;
      ALTER TABLE student_demo_grades ADD COLUMN IF NOT EXISTS demo_date TEXT;
      ALTER TABLE student_demo_grades ADD COLUMN IF NOT EXISTS eval_date TEXT;
    `,
  },
  {
    name: 'V124_demo_grade_updated_by',
    version: 124,
    sql: `
      ALTER TABLE student_demo_grades ADD COLUMN IF NOT EXISTS updated_by_name TEXT;
      ALTER TABLE student_demo_grades ADD COLUMN IF NOT EXISTS updated_by_email TEXT;
    `,
  },
  { name: 'V125_traffic_monitor_state', version: 125, sql: TRAFFIC_MONITOR_SCHEMA },
  {
    name: 'V126_teacher_portfolio',
    version: 126,
    sql: `
      -- Liên kết ứng viên HR với giáo viên sau khi hoàn tất onboarding.
      ALTER TABLE teachers
        ADD COLUMN IF NOT EXISTS hr_candidate_id INTEGER,
        ADD COLUMN IF NOT EXISTS personal_email VARCHAR(255);

      DO $$
      BEGIN
        IF to_regclass('public.hr_candidates') IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM pg_constraint
             WHERE conname = 'fk_teachers_hr_candidate'
               AND conrelid = 'teachers'::regclass
           ) THEN
          ALTER TABLE teachers
            ADD CONSTRAINT fk_teachers_hr_candidate
            FOREIGN KEY (hr_candidate_id)
            REFERENCES hr_candidates(id)
            ON DELETE SET NULL;
        END IF;
      END $$;

      CREATE UNIQUE INDEX IF NOT EXISTS uq_teachers_hr_candidate_id
        ON teachers(hr_candidate_id)
        WHERE hr_candidate_id IS NOT NULL;

      -- Chỉ backfill khi quan hệ email là duy nhất ở cả hai phía; không nối theo họ tên.
      WITH candidate_matches AS (
        SELECT
          t.code AS teacher_code,
          c.id AS candidate_id,
          COUNT(*) OVER (PARTITION BY t.code) AS candidates_per_teacher,
          COUNT(*) OVER (PARTITION BY c.id) AS teachers_per_candidate
        FROM teachers t
        JOIN hr_candidates c
          ON LOWER(TRIM(c.email)) IN (
            LOWER(TRIM(COALESCE(t.work_email, ''))),
            LOWER(TRIM(COALESCE(t."Work email", ''))),
            LOWER(TRIM(COALESCE(t.personal_email, '')))
          )
        WHERE TRIM(COALESCE(c.email, '')) <> ''
      )
      UPDATE teachers t
      SET hr_candidate_id = m.candidate_id
      FROM candidate_matches m
      WHERE t.code = m.teacher_code
        AND t.hr_candidate_id IS NULL
        AND m.candidates_per_teacher = 1
        AND m.teachers_per_candidate = 1;

      CREATE TABLE IF NOT EXISTS teacher_portfolios (
        id BIGSERIAL PRIMARY KEY,
        teacher_code VARCHAR(50) NOT NULL UNIQUE
          REFERENCES teachers(code) ON UPDATE CASCADE ON DELETE CASCADE,
        teacher_email_snapshot VARCHAR(255),
        public_slug VARCHAR(180) NOT NULL UNIQUE,
        status VARCHAR(20) NOT NULL DEFAULT 'published'
          CHECK (status IN ('published', 'revoked')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_teacher_portfolios_slug_status
        ON teacher_portfolios(public_slug, status);

      CREATE TABLE IF NOT EXISTS teacher_portfolio_educations (
        id BIGSERIAL PRIMARY KEY,
        portfolio_id BIGINT NOT NULL
          REFERENCES teacher_portfolios(id) ON DELETE CASCADE,
        institution VARCHAR(200) NOT NULL,
        qualification VARCHAR(160) NOT NULL,
        field_of_study VARCHAR(160),
        start_year INTEGER CHECK (start_year IS NULL OR start_year BETWEEN 1950 AND 2100),
        end_year INTEGER CHECK (end_year IS NULL OR end_year BETWEEN 1950 AND 2100),
        description VARCHAR(1000),
        display_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CHECK (start_year IS NULL OR end_year IS NULL OR end_year >= start_year)
      );

      CREATE INDEX IF NOT EXISTS idx_teacher_portfolio_educations_portfolio
        ON teacher_portfolio_educations(portfolio_id, display_order, id);

      CREATE TABLE IF NOT EXISTS teacher_portfolio_experiences (
        id BIGSERIAL PRIMARY KEY,
        portfolio_id BIGINT NOT NULL
          REFERENCES teacher_portfolios(id) ON DELETE CASCADE,
        organization VARCHAR(200) NOT NULL,
        job_title VARCHAR(160) NOT NULL,
        start_date DATE,
        end_date DATE,
        is_current BOOLEAN NOT NULL DEFAULT FALSE,
        description VARCHAR(1500),
        display_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CHECK (is_current = TRUE OR start_date IS NULL OR end_date IS NULL OR end_date >= start_date),
        CHECK (is_current = FALSE OR end_date IS NULL)
      );

      CREATE INDEX IF NOT EXISTS idx_teacher_portfolio_experiences_portfolio
        ON teacher_portfolio_experiences(portfolio_id, display_order, id);

      CREATE TABLE IF NOT EXISTS teacher_portfolio_achievements (
        id BIGSERIAL PRIMARY KEY,
        portfolio_id BIGINT NOT NULL
          REFERENCES teacher_portfolios(id) ON DELETE CASCADE,
        category VARCHAR(20) NOT NULL DEFAULT 'award'
          CHECK (category IN ('award', 'competition')),
        title VARCHAR(200) NOT NULL,
        organization VARCHAR(200),
        level VARCHAR(100),
        achieved_on DATE,
        description VARCHAR(1000),
        evidence_url VARCHAR(1000),
        verification_status VARCHAR(20) NOT NULL DEFAULT 'self_declared'
          CHECK (verification_status IN ('self_declared', 'pending', 'verified', 'rejected')),
        verified_by_email VARCHAR(255),
        verified_at TIMESTAMPTZ,
        verification_note VARCHAR(1000),
        display_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_teacher_portfolio_achievements_portfolio
        ON teacher_portfolio_achievements(portfolio_id, display_order, id);
      CREATE INDEX IF NOT EXISTS idx_teacher_portfolio_achievements_pending
        ON teacher_portfolio_achievements(verification_status)
        WHERE verification_status = 'pending';

      -- Bảng chứng chỉ trước đây chỉ được tạo bằng script thủ công; đưa vào migration
      -- để Teacher Portfolio hoạt động nhất quán trên môi trường mới.
      CREATE TABLE IF NOT EXISTS teacher_certificates (
        id SERIAL PRIMARY KEY,
        teacher_email VARCHAR(255) NOT NULL,
        certificate_name VARCHAR(500) NOT NULL,
        certificate_url TEXT NOT NULL,
        certificate_type VARCHAR(100),
        issue_date DATE,
        expiry_date DATE,
        description TEXT,
        cloudinary_public_id VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_teacher_certificates_email
        ON teacher_certificates(teacher_email);

      -- Vinh danh hiện có được nối bằng teacher_code ở các lần import tiếp theo.
      ALTER TABLE IF EXISTS teacher_monthly_honors
        ADD COLUMN IF NOT EXISTS teacher_code VARCHAR(50);
      CREATE INDEX IF NOT EXISTS idx_teacher_monthly_honors_teacher_code
        ON teacher_monthly_honors(teacher_code);

      -- Backfill có kiểm soát: ưu tiên email; nếu không có email thì chỉ nhận tên
      -- khớp tuyệt đối và duy nhất. Các trường hợp mơ hồ được giữ NULL để rà soát.
      WITH possible_matches AS (
        SELECT DISTINCT
          h.id AS honor_id,
          t.code AS teacher_code,
          CASE
            WHEN TRIM(COALESCE(h.email, '')) <> '' AND (
              LOWER(TRIM(h.email)) = LOWER(TRIM(COALESCE(t.work_email, '')))
              OR LOWER(TRIM(h.email)) = LOWER(TRIM(COALESCE(t."Work email", '')))
              OR LOWER(TRIM(h.email)) = LOWER(TRIM(COALESCE(t.personal_email, '')))
            ) THEN 0
            ELSE 1
          END AS priority
        FROM teacher_monthly_honors h
        JOIN teachers t ON (
          TRIM(COALESCE(h.email, '')) <> '' AND (
            LOWER(TRIM(h.email)) = LOWER(TRIM(COALESCE(t.work_email, '')))
            OR LOWER(TRIM(h.email)) = LOWER(TRIM(COALESCE(t."Work email", '')))
            OR LOWER(TRIM(h.email)) = LOWER(TRIM(COALESCE(t.personal_email, '')))
          )
        ) OR (
          LOWER(TRIM(h.full_name)) = LOWER(
            COALESCE(NULLIF(TRIM(t.full_name), ''), NULLIF(TRIM(t."Full name"), ''), '')
          )
        )
        WHERE h.teacher_code IS NULL
      ), best_priority AS (
        SELECT honor_id, MIN(priority) AS priority
        FROM possible_matches
        GROUP BY honor_id
      ), unique_best AS (
        SELECT p.honor_id, MIN(p.teacher_code) AS teacher_code
        FROM possible_matches p
        JOIN best_priority b ON b.honor_id = p.honor_id AND b.priority = p.priority
        GROUP BY p.honor_id
        HAVING COUNT(*) = 1
      )
      UPDATE teacher_monthly_honors h
      SET teacher_code = u.teacher_code
      FROM unique_best u
      WHERE h.id = u.honor_id AND h.teacher_code IS NULL;

      DROP TRIGGER IF EXISTS trg_teacher_portfolios_updated_at ON teacher_portfolios;
      CREATE TRIGGER trg_teacher_portfolios_updated_at
        BEFORE UPDATE ON teacher_portfolios
        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

      DROP TRIGGER IF EXISTS trg_teacher_portfolio_educations_updated_at ON teacher_portfolio_educations;
      CREATE TRIGGER trg_teacher_portfolio_educations_updated_at
        BEFORE UPDATE ON teacher_portfolio_educations
        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

      DROP TRIGGER IF EXISTS trg_teacher_portfolio_experiences_updated_at ON teacher_portfolio_experiences;
      CREATE TRIGGER trg_teacher_portfolio_experiences_updated_at
        BEFORE UPDATE ON teacher_portfolio_experiences
        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

      DROP TRIGGER IF EXISTS trg_teacher_portfolio_achievements_updated_at ON teacher_portfolio_achievements;
      CREATE TRIGGER trg_teacher_portfolio_achievements_updated_at
        BEFORE UPDATE ON teacher_portfolio_achievements
        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
    `,
  },
  {
    name: 'V127_teaching_monthly_schedules',
    version: 127,
    sql: `
      CREATE TABLE IF NOT EXISTS teaching_monthly_schedules (
        id BIGSERIAL PRIMARY KEY,
        staff_email VARCHAR(255) NOT NULL,
        staff_code VARCHAR(80) NOT NULL,
        staff_name VARCHAR(255) NOT NULL,
        role_code VARCHAR(30) NOT NULL,
        work_date DATE NOT NULL,
        work_pattern VARCHAR(40) NOT NULL CHECK (
          work_pattern IN (
            'morning_afternoon_evening',
            'morning_afternoon',
            'afternoon_evening',
            'morning_evening',
            'morning',
            'afternoon',
            'evening',
            'wfh',
            'day_off',
            'leave',
            'holiday',
            'full_time'
          )
        ),
        centre_ids INTEGER[] NOT NULL DEFAULT '{}',
        centre_codes TEXT[] NOT NULL DEFAULT '{}',
        is_flexible BOOLEAN NOT NULL DEFAULT FALSE,
        note VARCHAR(500),
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (staff_email, work_date)
      );

      CREATE INDEX IF NOT EXISTS idx_teaching_monthly_schedules_date
        ON teaching_monthly_schedules(work_date);
      CREATE INDEX IF NOT EXISTS idx_teaching_monthly_schedules_staff
        ON teaching_monthly_schedules(staff_email, work_date);
      CREATE INDEX IF NOT EXISTS idx_teaching_monthly_schedules_role
        ON teaching_monthly_schedules(role_code, work_date);

      DROP TRIGGER IF EXISTS trg_teaching_monthly_schedules_updated_at
        ON teaching_monthly_schedules;
      CREATE TRIGGER trg_teaching_monthly_schedules_updated_at
        BEFORE UPDATE ON teaching_monthly_schedules
        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

      ALTER TABLE dangky_lich_lam
        ADD COLUMN IF NOT EXISTS schedule_source VARCHAR(40);
      ALTER TABLE dangky_lich_lam
        ADD COLUMN IF NOT EXISTS source_schedule_id BIGINT;

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conname = 'fk_dangky_lich_lam_monthly_schedule'
        ) THEN
          ALTER TABLE dangky_lich_lam
            ADD CONSTRAINT fk_dangky_lich_lam_monthly_schedule
            FOREIGN KEY (source_schedule_id)
            REFERENCES teaching_monthly_schedules(id)
            ON DELETE CASCADE;
        END IF;
      END $$;

      CREATE INDEX IF NOT EXISTS idx_dangky_lich_lam_monthly_source
        ON dangky_lich_lam(source_schedule_id)
        WHERE source_schedule_id IS NOT NULL;

      INSERT INTO app_screens (
        route_path,
        label,
        group_name,
        sort_order,
        description,
        is_active
      )
      VALUES (
        '/admin/schedule',
        'Đăng ký lịch làm việc',
        'Quản lý Giáo viên & Vận hành',
        21,
        'Team Teaching đăng ký ca và cơ sở làm việc theo tuần',
        true
      )
      ON CONFLICT (route_path) DO UPDATE SET
        label = EXCLUDED.label,
        group_name = EXCLUDED.group_name,
        sort_order = EXCLUDED.sort_order,
        description = EXCLUDED.description,
        is_active = true;

      INSERT INTO app_permissions (user_id, route_path, can_access)
      SELECT u.id, '/admin/schedule', true
      FROM app_users u
      WHERE u.role IN ('super_admin', 'admin')
      ON CONFLICT (user_id, route_path) DO UPDATE SET can_access = true;

      DO $$
      DECLARE
        allowed_roles text[] := ARRAY[
          'TEGL+', 'TEGL', 'HO', 'LEADER', 'LEAD', 'CL', 'RL', 'AL',
          'TE', 'TC', 'TF'
        ];
      BEGIN
        IF to_regclass('public.roles') IS NOT NULL
           AND to_regclass('public.role_permissions') IS NOT NULL THEN
          INSERT INTO role_permissions (role_code, route_path)
          SELECT r.role_code, '/admin/schedule'
          FROM roles r
          WHERE r.role_code = ANY(allowed_roles)
          ON CONFLICT DO NOTHING;
        END IF;
      END $$;
    `,
  },
  {
    name: 'V128_teaching_weekly_schedule_ui',
    version: 128,
    sql: `
      COMMENT ON TABLE teaching_monthly_schedules IS
        'Team Teaching work schedules stored by actual work date and viewed by week';

      UPDATE app_screens
      SET label = 'Đăng ký lịch làm việc',
          description = 'Team Teaching đăng ký ca và cơ sở làm việc theo tuần',
          group_name = 'Quản lý Giáo viên & Vận hành',
          sort_order = 21,
          is_active = true
      WHERE route_path = '/admin/schedule';
    `,
  },
  {
    name: 'V129_teaching_monthly_schedule_ui',
    version: 129,
    sql: `
      COMMENT ON TABLE teaching_monthly_schedules IS
        'Team Teaching work schedules stored by actual work date, registered and viewed by month';

      UPDATE app_screens
      SET label = 'Đăng ký lịch làm việc',
          description = 'Team Teaching đăng ký ca và cơ sở làm việc theo tháng',
          group_name = 'Quản lý Giáo viên & Vận hành',
          sort_order = 21,
          is_active = true
      WHERE route_path = '/admin/schedule';
    `,
  },
  {
    name: 'V130_lecture_review_applications',
    version: 130,
    sql: `
      CREATE TABLE IF NOT EXISTS lecture_review_applications (
        id BIGSERIAL PRIMARY KEY,
        manager_leader_code VARCHAR(80) NOT NULL,
        manager_leader_name VARCHAR(255) NOT NULL,
        manager_role_code VARCHAR(30) NOT NULL,
        center_id INTEGER REFERENCES centers(id) ON UPDATE CASCADE ON DELETE SET NULL,
        center_name VARCHAR(255) NOT NULL,
        candidate_name VARCHAR(255) NOT NULL,
        lms_code VARCHAR(80) NOT NULL,
        review_date DATE NOT NULL,
        reviewer_name VARCHAR(255) NOT NULL,
        teaching_block VARCHAR(30) NOT NULL CHECK (
          teaching_block IN ('coding', 'art', 'robotics', 'age_4_plus')
        ),
        material_bucket TEXT NOT NULL,
        material_key TEXT NOT NULL,
        material_file_name TEXT NOT NULL,
        material_file_type VARCHAR(255) NOT NULL,
        material_file_size BIGINT NOT NULL CHECK (
          material_file_size > 0 AND material_file_size <= 104857600
        ),
        registered_by_user_id INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
        registered_by_email VARCHAR(255) NOT NULL,
        scoring_status VARCHAR(100),
        evaluation_score NUMERIC(6, 2),
        theory_score NUMERIC(6, 2),
        final_score NUMERIC(6, 2),
        total_lesson INTEGER,
        training_status VARCHAR(255),
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_lra_review_date
        ON lecture_review_applications(review_date DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_lra_manager_leader
        ON lecture_review_applications(manager_leader_code, review_date DESC);
      CREATE INDEX IF NOT EXISTS idx_lra_center
        ON lecture_review_applications(center_id, review_date DESC);
      CREATE INDEX IF NOT EXISTS idx_lra_lms_code
        ON lecture_review_applications(LOWER(lms_code));
      CREATE INDEX IF NOT EXISTS idx_lra_candidate_name
        ON lecture_review_applications(LOWER(candidate_name));

      DROP TRIGGER IF EXISTS trg_lecture_review_applications_updated_at
        ON lecture_review_applications;
      CREATE TRIGGER trg_lecture_review_applications_updated_at
        BEFORE UPDATE ON lecture_review_applications
        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

      INSERT INTO app_screens (
        route_path,
        label,
        group_name,
        sort_order,
        description,
        is_active
      )
      VALUES
        (
          '/admin/dang-ky-duyet-giang',
          'Đăng Ký Duyệt Giảng',
          'Quản lý Giáo viên & Vận hành',
          22,
          'Leader/TE đăng ký lịch và tài liệu duyệt giảng cho giáo viên',
          true
        ),
        (
          '/admin/quan-ly-dang-ky-duyet-giang',
          'Quản Lý Đăng Ký Duyệt Giảng',
          'Quản lý Giáo viên & Vận hành',
          23,
          'Danh sách và bộ lọc phiếu đăng ký duyệt giảng',
          true
        )
      ON CONFLICT (route_path) DO UPDATE SET
        label = EXCLUDED.label,
        group_name = EXCLUDED.group_name,
        sort_order = EXCLUDED.sort_order,
        description = EXCLUDED.description,
        is_active = true;

      INSERT INTO app_permissions (user_id, route_path, can_access)
      SELECT
        u.id,
        screen.route_path,
        true
      FROM app_users u
      CROSS JOIN (
        VALUES
          ('/admin/dang-ky-duyet-giang'),
          ('/admin/quan-ly-dang-ky-duyet-giang')
      ) AS screen(route_path)
      WHERE u.role IN ('super_admin', 'admin')
      ON CONFLICT (user_id, route_path) DO UPDATE SET can_access = true;

      DO $$
      DECLARE
        allowed_roles text[] := ARRAY[
          'CL', 'AL', 'RL', 'TE', 'TEGL', 'TEGL+', 'LEADER'
        ];
      BEGIN
        IF to_regclass('public.roles') IS NOT NULL
           AND to_regclass('public.role_permissions') IS NOT NULL THEN
          INSERT INTO role_permissions (role_code, route_path)
          SELECT
            r.role_code,
            screen.route_path
          FROM roles r
          CROSS JOIN (
            VALUES
              ('/admin/dang-ky-duyet-giang'),
              ('/admin/quan-ly-dang-ky-duyet-giang')
          ) AS screen(route_path)
          WHERE UPPER(r.role_code) = ANY(allowed_roles)
          ON CONFLICT DO NOTHING;
        END IF;
      END $$;
    `,
  },
  {
    name: 'V131_lecture_review_room_and_time',
    version: 131,
    sql: `
      ALTER TABLE lecture_review_applications
        ADD COLUMN IF NOT EXISTS room_name VARCHAR(120),
        ADD COLUMN IF NOT EXISTS review_time TIME WITHOUT TIME ZONE;

      COMMENT ON COLUMN lecture_review_applications.room_name IS
        'Phòng học hoặc phòng tổ chức buổi duyệt giảng';
      COMMENT ON COLUMN lecture_review_applications.review_time IS
        'Giờ bắt đầu buổi duyệt giảng theo giờ địa phương';
    `,
  },
  {
    name: 'V132_hc_operations_view',
    version: 132,
    sql: `
      INSERT INTO app_screens (
        route_path,
        label,
        group_name,
        sort_order,
        description,
        is_active
      )
      VALUES (
        '/admin/quan-ly-portfolio-giao-vien',
        'Quản Lý Portfolio Giáo Viên',
        'Quản lý Giáo viên & Vận hành',
        24,
        'Danh sách Portfolio giáo viên và đường dẫn xem công khai dành cho HC',
        true
      )
      ON CONFLICT (route_path) DO UPDATE SET
        label = EXCLUDED.label,
        group_name = EXCLUDED.group_name,
        sort_order = EXCLUDED.sort_order,
        description = EXCLUDED.description,
        is_active = true;

      INSERT INTO role_permissions (role_code, route_path)
      SELECT role_code, '/admin/quan-ly-portfolio-giao-vien'
      FROM roles
      WHERE UPPER(role_code) = 'HC'
      ON CONFLICT DO NOTHING;

      INSERT INTO app_permissions (user_id, route_path, can_access)
      SELECT id, '/account/interface-switch-disabled', true
      FROM app_users
      WHERE LOWER(TRIM(email)) = 'hc@mindx.edu.vn'
      ON CONFLICT (user_id, route_path) DO UPDATE SET can_access = true;
    `,
  },
  {
    name: 'V133_remove_legacy_work_schedule',
    version: 133,
    sql: `
      DELETE FROM app_permissions
      WHERE route_path = '/admin/page4/quan-ly-lich-lam-viec';

      DELETE FROM role_permissions
      WHERE route_path = '/admin/page4/quan-ly-lich-lam-viec';

      DELETE FROM app_screens
      WHERE route_path = '/admin/page4/quan-ly-lich-lam-viec';
    `,
  },
  {
    name: 'V134_teacher_portfolio_portrait',
    version: 134,
    sql: `
      ALTER TABLE teacher_portfolios
        ADD COLUMN IF NOT EXISTS portrait_url TEXT,
        ADD COLUMN IF NOT EXISTS portrait_storage_key VARCHAR(600);

      COMMENT ON COLUMN teacher_portfolios.portrait_url IS
        'Ảnh chân dung do giáo viên chọn riêng cho portfolio; để trống sẽ dùng avatar TPS.';
      COMMENT ON COLUMN teacher_portfolios.portrait_storage_key IS
        'Object key trong bucket mindx-teacher-portfolios để dọn ảnh khi thay hoặc xóa.';
    `,
  },
  {
    name: 'V135_facility_evaluation_screen',
    version: 135,
    sql: `
      INSERT INTO app_screens (route_path, label, group_name, sort_order, description, is_active)
      VALUES (
        '/admin/phieu-danh-gia-co-so',
        'Phiếu đánh giá cơ sở',
        'Quản lý Giáo viên & Vận hành',
        25,
        'Tạo link public và theo dõi phiếu CM/CSL đánh giá leader theo cơ sở TPS',
        true
      )
      ON CONFLICT (route_path) DO UPDATE SET
        label = EXCLUDED.label,
        group_name = EXCLUDED.group_name,
        sort_order = EXCLUDED.sort_order,
        description = EXCLUDED.description,
        is_active = true;

      UPDATE app_screens
      SET sort_order = 26
      WHERE route_path = '/admin/phieu-danh-gia-giao-vien';

      -- Screen catalog only. Grant access explicitly in user management.
    `,
  },
  {
    name: 'V136_check_cong_feedback_schedule_state',
    version: 136,
    sql: `
      ALTER TABLE check_cong_feedback_settings
        ADD COLUMN IF NOT EXISTS opened_notified_at TIMESTAMP WITH TIME ZONE;

      -- Luồng cũ đã gửi thông báo ngay khi bật is_open. Đánh dấu các lịch đang
      -- mở là đã thông báo để lần deploy đầu tiên không gửi trùng hàng loạt.
      UPDATE check_cong_feedback_settings
      SET opened_notified_at = COALESCE(opened_notified_at, updated_at, CURRENT_TIMESTAMP)
      WHERE is_open IS TRUE
        AND opened_notified_at IS NULL;
    `,
  },
  {
    name: 'V136_auth_lookup_indexes',
    version: 137,
    sql: `
      -- resolveAppUserAccessForEmail tra teaching_leaders theo LOWER(TRIM(email)) trên mọi request của leader.
      CREATE INDEX IF NOT EXISTS idx_teaching_leaders_email_norm
      ON teaching_leaders (LOWER(TRIM(email)));

      CREATE INDEX IF NOT EXISTS idx_app_permissions_user_access
      ON app_permissions (user_id)
      WHERE can_access = true;

      CREATE INDEX IF NOT EXISTS idx_user_roles_user_id
      ON user_roles (user_id);
    `,
  },
  {
    name: 'V135_promotional_popups',
    version: 135,
    sql: `
      CREATE TABLE IF NOT EXISTS promotional_popups (
        id SERIAL PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        badge VARCHAR(50),
        description TEXT NOT NULL,
        popup_type VARCHAR(50) DEFAULT 'modal_center',
        banner_image_url TEXT,
        primary_btn_text VARCHAR(100) NOT NULL,
        primary_btn_url TEXT NOT NULL,
        open_in_new_tab BOOLEAN DEFAULT false,
        secondary_btn_text VARCHAR(100),
        audience_type VARCHAR(30) NOT NULL DEFAULT 'ALL',
        target_roles TEXT[],
        target_center_ids INT[],
        frequency_type VARCHAR(30) NOT NULL DEFAULT 'once_ever',
        priority INT DEFAULT 0,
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
    `,
  },
  {
    name: 'V136_lecture_review_scoring',
    version: 136,
    sql: `
      ALTER TABLE lecture_review_applications
        ADD COLUMN IF NOT EXISTS evaluation_format VARCHAR(20) DEFAULT 'online',
        ADD COLUMN IF NOT EXISTS evaluation_details JSONB,
        ADD COLUMN IF NOT EXISTS evaluation_general_feedback TEXT,
        ADD COLUMN IF NOT EXISTS evaluated_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS evaluated_by_name VARCHAR(255);
    `,
  },
  {
    name: 'V137_promotional_popup_ai_image',
    version: 137,
    sql: `
      ALTER TABLE promotional_popups
        ADD COLUMN IF NOT EXISTS ai_image_url TEXT,
        ADD COLUMN IF NOT EXISTS use_ai_image BOOLEAN DEFAULT true;
    `,
  },
  {
    name: 'V138_promotional_popup_custom_background',
    version: 138,
    sql: `
      ALTER TABLE promotional_popups
        ADD COLUMN IF NOT EXISTS bg_color VARCHAR(100),
        ADD COLUMN IF NOT EXISTS bg_image_url TEXT;
    `,
  },
  {
    name: 'V139_align_payroll_center_codes_with_lms',
    version: 139,
    sql: `
      -- Keep center IDs and their manager assignments; align only confirmed
      -- one-to-one records with the active LMS shortName values.
      CREATE UNIQUE INDEX IF NOT EXISTS idx_centers_short_code_normalized_unique
      ON centers ((LOWER(BTRIM(short_code))))
      WHERE short_code IS NOT NULL;

      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM (VALUES
            ('25LB', 'HN-VHRS'), ('HN-OP', 'Oceanpark1'),
            ('BN-TS', '01NVT'), ('HN-CLDA', 'HN-CL'),
            ('HN-NGD', 'HN-NGĐ'), ('HN-TPGL', 'HN-GL'),
            ('HY-ECOPARK', 'HN-ECP'), ('MB-BGBN', '182NTMK'),
            ('MB-HPHD', '169BĐ'), ('MB-HYTB', '309LTK'),
            ('MB-NDNB', '162VNG'), ('MN-BDTA', '40LT1'),
            ('MN-TNLA', '45QL62'),
            ('MN-VTBR', '106LD')
          ) AS m(old_code, new_code)
          JOIN centers old_center ON old_center.short_code = m.old_code
          JOIN centers new_center ON new_center.short_code = m.new_code
            AND new_center.id <> old_center.id
        ) THEN
          RAISE EXCEPTION 'Cannot align center codes: target code already belongs to another TPS center';
        END IF;
      END $$;

      WITH code_map(old_code, new_code, lms_name) AS (
        VALUES
          ('25LB', 'HN-VHRS', 'HN - Vinhomes Riverside'),
          ('HN-OP', 'Oceanpark1', 'HN - Ocean Park 1'),
          ('BN-TS', '01NVT', 'Từ Sơn - Số 01 Nguyễn Văn Trỗi'),
          ('HN-CLDA', 'HN-CL', 'HN - Cao Lỗ'),
          ('HN-NGD', 'HN-NGĐ', 'HN - Khu Ngoại Giao Đoàn'),
          ('HN-TPGL', 'HN-GL', 'HN - TP Giao Lưu'),
          ('HY-ECOPARK', 'HN-ECP', 'HN - Ecopark'),
          ('MB-BGBN', '182NTMK', 'Bắc Ninh - Bắc Giang'),
          ('MB-HPHD', '169BĐ', 'Hải Phòng - Hải Dương'),
          ('MB-HYTB', '309LTK', 'Hưng Yên - Thái Bình'),
          ('MB-NDNB', '162VNG', 'Ninh Bình - Nam Định'),
          ('MN-BDTA', '40LT1', 'Thuận An - Bình Dương'),
          ('MN-TNLA', '45QL62', 'Tây Ninh - Long An'),
          ('MN-VTBR', '106LD', 'Vũng Tàu - Bà Rịa')
      )
      UPDATE centers c
      SET short_code = m.new_code,
          full_name = m.lms_name,
          updated_at = CURRENT_TIMESTAMP
      FROM code_map m
      WHERE c.short_code = m.old_code
        -- LMS also has a separate 25LB (Long Biên). Only rename the TPS
        -- record that represents Vinhomes Riverside.
        AND (m.old_code <> '25LB' OR LOWER(c.full_name) LIKE '%vinhomes riverside%');

      -- 10TP (10 Trần Phú) and 102TP (102 Trần Phú) are distinct addresses.
      -- 1564367 is present only in the November 2026 payroll export; every
      -- class row under that code starts with 3T2-.
      INSERT INTO centers (short_code, full_name, display_name, region, status)
      VALUES
        ('102TP', 'HN - 102 Trần Phú', 'Hà Nội - 102 Trần Phú', 'HN 1', 'Active'),
        ('22CTC', 'HN - 22C Thành Công', 'Hà Nội - Thành Công', 'HN 2', 'Active'),
        ('MN-HCM-NDT-01', 'Trường mầm non Chào bạn nhỏ (Redbean)', 'Chào bạn nhỏ (Redbean)', 'MiniBU', 'Active'),
        ('MN-HCM-CTLGV', 'Trường Mầm non Kokoro Cityland', 'Kokoro Cityland', 'MiniBU', 'Active'),
        ('1564367', 'HCM - 3 Tháng 2', '3 Tháng 2 (1564367)', 'HCM 3', 'Active')
      ON CONFLICT DO NOTHING;
    `,
  },
  {
    name: 'V140_check_cong_center_reviewers',
    version: 140,
    sql: `
      -- Two active LMS centres listed in the staffing roster were missing in TPS.
      INSERT INTO centers (short_code, full_name, display_name, region, status)
      VALUES
        ('01QT', 'HCM - 01 Quang Trung', 'Quang Trung', 'HCM 1', 'Active'),
        ('25LB', 'HN - Long Biên', 'Long Biên', 'HN 1', 'Active')
      ON CONFLICT DO NOTHING;

      -- These work emails were confirmed for the TC/TE names in the staffing roster.
      INSERT INTO app_users (email, display_name, role, auth_type, is_active)
      VALUES
        ('anhttm01@mindx.com.vn', 'Trần Thị Minh Anh', 'manager', 'firebase', true),
        ('thinhth01@mindx.com.vn', 'Trịnh Hưng Thịnh', 'manager', 'firebase', true),
        ('hoanhx01@mindx.com.vn', 'Hồ Xuân Hoàn', 'manager', 'firebase', true)
      ON CONFLICT (email) DO NOTHING;

      INSERT INTO user_roles (user_id, role_code)
      SELECT u.id, r.role_code
      FROM (VALUES
        ('anhttm01@mindx.com.vn', 'TC'),
        ('thinhth01@mindx.com.vn', 'TC'),
        ('hoanhx01@mindx.com.vn', 'TE')
      ) AS r(email, role_code)
      JOIN app_users u ON LOWER(BTRIM(u.email)) = r.email
      ON CONFLICT (user_id, role_code) DO NOTHING;

      -- Manager-centre membership also makes the assigned centres available
      -- in the existing management navigation and other centre pickers.
      WITH wanted(email, code) AS (
        SELECT 'hunghv@mindx.com.vn', c.short_code FROM centers c
        WHERE c.short_code IN (
          'HN-VHRS', 'HN-VHSC', 'HN-CL', 'HN-NGĐ', 'HN-GL', 'HN-DM',
          'HN-ECP', '169BĐ', '309LTK', '182NTMK', '162VNG'
        )
        UNION ALL
        SELECT 'huyenhvt@mindx.com.vn', c.short_code FROM centers c
        WHERE c.short_code IN (
          'HCM-VHCP', 'HCM-VHGP', '106LD', '40LT1', '45QL62',
          'HCM-NDT', 'HCM-MIZUKI', 'MN-HCM-NDT-01', 'MN-HCM-CTLGV'
        )
        UNION ALL
        SELECT 'anhttm01@mindx.com.vn', c.short_code FROM centers c
        WHERE c.region = 'HN 2' OR c.short_code IN ('HN-VHSC', 'HN-CL', 'HN-NGĐ')
        UNION ALL
        SELECT 'thinhth01@mindx.com.vn', '268TNH'
        UNION ALL
        SELECT 'hoanhx01@mindx.com.vn', '67ĐLLN'
      )
      INSERT INTO manager_centers (user_id, center_id)
      SELECT DISTINCT u.id, c.id
      FROM wanted w
      JOIN app_users u ON LOWER(BTRIM(u.email)) = w.email AND u.is_active IS TRUE
      JOIN centers c ON c.short_code = w.code
      ON CONFLICT (user_id, center_id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS check_cong_center_reviewers (
        center_id INTEGER NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
        reviewer_type VARCHAR(2) NOT NULL CHECK (reviewer_type IN ('TC', 'TE')),
        priority INTEGER NOT NULL DEFAULT 0,
        source VARCHAR(40) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT true,
        PRIMARY KEY (center_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_check_cong_center_reviewers_user
      ON check_cong_center_reviewers (user_id);

      -- Area TC: one person covers every active centre in that region.
      WITH regional(region, email) AS (VALUES
        ('HCM 1', 'binhttt@mindx.com.vn'),
        ('HCM 4', 'binhttt@mindx.com.vn'),
        ('HCM 2', 'huyenhvt@mindx.com.vn'),
        ('HCM 3', 'huyenhvt@mindx.com.vn'),
        ('HN 1', 'ducha01@mindx.com.vn'),
        ('HN 2', 'anhttm01@mindx.com.vn')
      )
      INSERT INTO check_cong_center_reviewers (center_id, user_id, reviewer_type, priority, source)
      SELECT c.id, u.id, 'TC', 0, 'staff_roster_area'
      FROM regional r
      JOIN centers c ON c.region = r.region AND c.status = 'Active' AND c.short_code <> 'testmail'
      JOIN app_users u ON LOWER(BTRIM(u.email)) = r.email
      ON CONFLICT (center_id, user_id) DO UPDATE SET
        reviewer_type = EXCLUDED.reviewer_type,
        priority = EXCLUDED.priority,
        source = EXCLUDED.source,
        is_active = true;

      -- A named TC at a centre takes precedence over the MiniHub TC.
      WITH named(code, email) AS (VALUES
        ('HN-VHRS', 'ducha01@mindx.com.vn'),
        ('HN-VHSC', 'anhttm01@mindx.com.vn'),
        ('HN-CL', 'anhttm01@mindx.com.vn'),
        ('HN-NGĐ', 'anhttm01@mindx.com.vn'),
        ('268TNH', 'thinhth01@mindx.com.vn')
      )
      INSERT INTO check_cong_center_reviewers (center_id, user_id, reviewer_type, priority, source)
      SELECT c.id, u.id, 'TC', 0, 'staff_roster_centre'
      FROM named n
      JOIN centers c ON c.short_code = n.code
      JOIN app_users u ON LOWER(BTRIM(u.email)) = n.email
      ON CONFLICT (center_id, user_id) DO UPDATE SET
        reviewer_type = EXCLUDED.reviewer_type,
        priority = EXCLUDED.priority,
        source = EXCLUDED.source,
        is_active = true;

      -- MiniHub TC covers unassigned northern/southern MiniBU centres.
      WITH mini(email, code) AS (
        SELECT 'hunghv@mindx.com.vn', c.short_code FROM centers c
        WHERE c.short_code IN (
          'HN-VHRS', 'HN-VHSC', 'HN-CL', 'HN-NGĐ', 'HN-GL', 'HN-DM',
          'HN-ECP', '169BĐ', '309LTK', '182NTMK', '162VNG'
        )
        UNION ALL
        SELECT 'huyenhvt@mindx.com.vn', c.short_code FROM centers c
        WHERE c.short_code IN (
          'HCM-VHCP', 'HCM-VHGP', '106LD', '40LT1', '45QL62',
          'HCM-NDT', 'HCM-MIZUKI', 'MN-HCM-NDT-01', 'MN-HCM-CTLGV'
        )
      )
      INSERT INTO check_cong_center_reviewers (center_id, user_id, reviewer_type, priority, source)
      SELECT c.id, u.id, 'TC', 10, 'mini_hub'
      FROM mini m
      JOIN centers c ON c.short_code = m.code
      JOIN app_users u ON LOWER(BTRIM(u.email)) = m.email
      ON CONFLICT (center_id, user_id) DO UPDATE SET
        reviewer_type = EXCLUDED.reviewer_type,
        priority = EXCLUDED.priority,
        source = EXCLUDED.source,
        is_active = true;

      -- TE is eligible only when no active TC is available for that centre.
      -- Phạm Tiến Thịnh also acts as TE at Hải Phòng/Từ Sơn per the roster.
      WITH executive(code, email) AS (VALUES
        ('HCM-Online', 'trungn@mindx.com.vn'),
        ('DArt', 'nhanpt@mindx.net.vn'),
        ('253PVT', 'vuta@mindx.com.vn'),
        ('40LT1', 'vuta@mindx.com.vn'),
        ('BD-TA', 'vuta@mindx.com.vn'),
        ('76NAN', 'quangcd@mindx.com.vn'),
        ('205ALHP', 'tuanpa@mindx.com.vn'),
        ('153QTHD', 'trungn@mindx.com.vn'),
        ('230ĐLBD', 'khiemlt@mindx.com.vn'),
        ('268TNH', 'thinhpt@mindx.com.vn'),
        ('01NVT', 'thinhpt@mindx.com.vn'),
        ('70NVC', 'datnt12@mindx.net.vn'),
        ('299LTT', 'songh@mindx.com.vn'),
        ('04HVT', 'minhdt@mindx.com.vn'),
        ('01TP', 'khanhnn@mindx.com.vn'),
        ('1606AHV', 'vuonglq@mindx.net.vn'),
        ('255-257HV', 'nguyentrongquymanh@mindx.net.vn'),
        ('DLLL', 'tunglk@mindx.com.vn'),
        ('67ĐLLN', 'hoanhx01@mindx.com.vn')
      )
      INSERT INTO check_cong_center_reviewers (center_id, user_id, reviewer_type, priority, source)
      SELECT c.id, u.id, 'TE', 0, 'staff_roster_centre'
      FROM executive e
      JOIN centers c ON c.short_code = e.code
      JOIN app_users u ON LOWER(BTRIM(u.email)) = e.email
      ON CONFLICT (center_id, user_id) DO UPDATE SET
        reviewer_type = EXCLUDED.reviewer_type,
        priority = EXCLUDED.priority,
        source = EXCLUDED.source,
        is_active = true;

      CREATE OR REPLACE VIEW check_cong_active_center_reviewers AS
      SELECT DISTINCT ON (a.center_id)
        a.center_id,
        a.user_id,
        LOWER(BTRIM(u.email)) AS email,
        a.reviewer_type
      FROM check_cong_center_reviewers a
      JOIN app_users u ON u.id = a.user_id
        AND u.is_active IS TRUE
        AND u.role IN ('manager', 'admin', 'super_admin')
      JOIN centers c ON c.id = a.center_id AND c.status = 'Active'
      WHERE a.is_active IS TRUE
      ORDER BY a.center_id,
        CASE WHEN a.reviewer_type = 'TC' THEN 0 ELSE 1 END,
        a.priority,
        a.user_id;
    `,
  },
  {
    name: 'V141_onboarding_theory_exam',
    version: 141,
    sql: `
      CREATE TABLE IF NOT EXISTS onboarding_theory_attempts (
        id BIGSERIAL PRIMARY KEY,
        candidate_id INTEGER REFERENCES hr_candidates(id),
        teacher_code TEXT,
        assignment_id INTEGER NOT NULL REFERENCES training_video_assignments(id),
        questions_snapshot JSONB NOT NULL,
        answers JSONB NOT NULL DEFAULT '{}'::jsonb,
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deadline_at TIMESTAMPTZ NOT NULL,
        closed_at TIMESTAMPTZ,
        status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'graded')),
        score NUMERIC(5,2),
        UNIQUE (candidate_id, assignment_id)
      );
      CREATE INDEX IF NOT EXISTS idx_onboarding_theory_due
        ON onboarding_theory_attempts (deadline_at) WHERE status = 'in_progress';
      CREATE UNIQUE INDEX IF NOT EXISTS idx_onboarding_theory_teacher_attempt
        ON onboarding_theory_attempts (teacher_code, assignment_id) WHERE teacher_code IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_one_onboarding_final_exam
        ON training_video_assignments (target_ref) WHERE target_ref = 'final_exam';

      WITH new_assignment AS (
        INSERT INTO training_video_assignments
          (video_id, assignment_title, assignment_type, description, assignment_context, training_stage, target_ref)
        SELECT NULL, 'Kiểm tra lý thuyết sư phạm', 'exam',
          'Bài kiểm tra lý thuyết sau khi hoàn thành 4 video đầu vào. Thời gian 60 phút, một lượt làm.',
          'input_training', 'pedagogy_training', 'final_exam'
        WHERE NOT EXISTS (
          SELECT 1 FROM training_video_assignments WHERE target_ref = 'final_exam'
        )
        RETURNING id
      )
      INSERT INTO training_assignment_questions
        (assignment_id, question_text, question_type, options, correct_answer, points, order_number, difficulty)
      SELECT a.id, q.question_text, 'multiple_choice', q.options, q.correct_answer,
             1, q.order_number, 'medium'
      FROM new_assignment a
      CROSS JOIN jsonb_to_recordset('${onboardingTheorySeedJson}'::jsonb)
        AS q(question_text TEXT, options JSONB, correct_answer TEXT, order_number INTEGER);
    `,
  },
  {
    name: 'V142_onboarding_theory_teacher_attempts',
    version: 142,
    sql: `
      ALTER TABLE onboarding_theory_attempts
        ALTER COLUMN candidate_id DROP NOT NULL,
        ADD COLUMN IF NOT EXISTS teacher_code TEXT;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_onboarding_theory_teacher_attempt
        ON onboarding_theory_attempts (teacher_code, assignment_id) WHERE teacher_code IS NOT NULL;
      ALTER TABLE onboarding_theory_attempts
        ADD CONSTRAINT onboarding_theory_attempt_owner_check
        CHECK (candidate_id IS NOT NULL OR teacher_code IS NOT NULL);
    `,
  },
  {
    name: 'V143_onboarding_video_stage',
    version: 143,
    sql: `
      ALTER TABLE training_videos
        ADD COLUMN IF NOT EXISTS onboarding_stage VARCHAR(40);

      UPDATE training_videos AS video
      SET onboarding_stage = COALESCE(
        (SELECT assignment.training_stage
         FROM training_video_assignments AS assignment
         WHERE assignment.video_id = video.id
           AND assignment.training_stage IN ('centralized_training', 'pedagogy_training')
         ORDER BY assignment.id DESC LIMIT 1),
        'pedagogy_training'
      )
      WHERE video.video_category = 'onboarding' AND video.onboarding_stage IS NULL;

      CREATE INDEX IF NOT EXISTS idx_onboarding_videos_stage_lesson
        ON training_videos (onboarding_stage, status, lesson_number)
        WHERE video_category = 'onboarding';

      CREATE UNIQUE INDEX IF NOT EXISTS idx_teacher_onboarding_active_lesson
        ON training_videos (lesson_number)
        WHERE video_category = 'onboarding'
          AND onboarding_stage = 'teacher_onboarding'
          AND status = 'active';
    `,
  },
  {
    name: 'V144_checkout_management_screen',
    version: 144,
    sql: `
      INSERT INTO app_screens (route_path, label, group_name, sort_order, description, is_active)
      VALUES (
        '/admin/quan-ly-phieu-trai-nghiem',
        'Quản lý phiếu trải nghiệm',
        'Quản lý Giáo viên & Vận hành',
        25,
        'Tìm kiếm và theo dõi phiếu kết quả trải nghiệm đánh giá học viên',
        true
      )
      ON CONFLICT (route_path) DO NOTHING;

      UPDATE app_screens
      SET sort_order = CASE route_path
        WHEN '/admin/phieu-danh-gia-co-so' THEN 26
        WHEN '/admin/phieu-danh-gia-giao-vien' THEN 27
      END
      WHERE route_path IN ('/admin/phieu-danh-gia-co-so', '/admin/phieu-danh-gia-giao-vien');

      INSERT INTO app_permissions (user_id, route_path, can_access)
      SELECT user_id, '/admin/quan-ly-phieu-trai-nghiem', true
      FROM app_permissions
      WHERE route_path = '/admin/quan-ly-qc' AND can_access = true
      ON CONFLICT (user_id, route_path) DO NOTHING;

      INSERT INTO role_permissions (role_code, route_path)
      SELECT role_code, '/admin/quan-ly-phieu-trai-nghiem'
      FROM role_permissions
      WHERE route_path = '/admin/quan-ly-qc'
      ON CONFLICT DO NOTHING;
    `,
  },
  {
    name: 'V145_tegl_plus_teaching_tm_screens',
    version: 145,
    sql: `
      ALTER TABLE roles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

      INSERT INTO roles (role_code, role_name, department, description, is_active)
      VALUES (
        'TEGL+',
        'Teaching Executive Group Leader Plus',
        'TEACHING',
        'Teaching Executive Group Leader Plus',
        true
      )
      ON CONFLICT (role_code) DO UPDATE SET
        role_name = EXCLUDED.role_name,
        department = EXCLUDED.department,
        description = EXCLUDED.description,
        is_active = true;

      DELETE FROM role_permissions
      WHERE role_code = 'TEGL+'
        AND route_path NOT IN (
          SELECT route_path FROM role_permissions WHERE role_code = 'TM'
        );

      INSERT INTO role_permissions (role_code, route_path)
      SELECT 'TEGL+', route_path
      FROM role_permissions
      WHERE role_code = 'TM'
      ON CONFLICT (role_code, route_path) DO NOTHING;
    `,
  },
  {
    name: 'V146_tegl_plus_group_with_tegl',
    version: 146,
    sql: `
      ALTER TABLE roles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

      UPDATE roles
      SET department = (SELECT department FROM roles WHERE role_code = 'TEGL')
      WHERE role_code = 'TEGL+'
        AND EXISTS (SELECT 1 FROM roles WHERE role_code = 'TEGL')
        AND department IS DISTINCT FROM (SELECT department FROM roles WHERE role_code = 'TEGL');
    `,
  },
  {
    name: 'V147_salary_reward_registration',
    version: 147,
    sql: `
      ALTER TABLE salary_deals
        ADD COLUMN IF NOT EXISTS manager_email VARCHAR(255),
        ADD COLUMN IF NOT EXISTS manager_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS request_area VARCHAR(100),
        ADD COLUMN IF NOT EXISTS assigned_tegl_email VARCHAR(255),
        ADD COLUMN IF NOT EXISTS tegl_plus_email VARCHAR(255),
        ADD COLUMN IF NOT EXISTS tegl_plus_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS tegl_plus_note TEXT,
        ADD COLUMN IF NOT EXISTS tegl_plus_decided_at TIMESTAMP;

      CREATE INDEX IF NOT EXISTS idx_salary_deals_assigned_tegl
        ON salary_deals (LOWER(assigned_tegl_email), created_at DESC);

      UPDATE app_screens SET label = 'Đăng ký lương và thưởng'
      WHERE route_path = '/admin/tao-deal-luong';
      UPDATE app_screens SET label = 'Quản lý đăng ký lương & thưởng'
      WHERE route_path = '/admin/deal-luong';

      INSERT INTO role_permissions (role_code, route_path)
      SELECT role_code, '/admin/tao-deal-luong'
      FROM roles WHERE role_code IN ('CL', 'AL', 'RL', 'TC', 'TE')
      ON CONFLICT (role_code, route_path) DO NOTHING;

      INSERT INTO role_permissions (role_code, route_path)
      SELECT role_code, '/admin/deal-luong'
      FROM roles WHERE role_code IN ('TEGL', 'TEGL+')
      ON CONFLICT (role_code, route_path) DO NOTHING;
    `,
  },
  {
    name: 'V148_salary_registration_leader_access',
    version: 148,
    sql: `
      DELETE FROM role_permissions
      WHERE route_path = '/admin/tao-deal-luong'
        AND role_code IN ('TM', 'TEGL+');
    `,
  },
  {
    name: 'V149_lecture_review_nullable_csv_fields',
    version: 149,
    sql: `
      ALTER TABLE lecture_review_applications
        ALTER COLUMN teaching_block DROP NOT NULL,
        ALTER COLUMN material_bucket DROP NOT NULL,
        ALTER COLUMN material_key DROP NOT NULL,
        ALTER COLUMN material_file_name DROP NOT NULL,
        ALTER COLUMN material_file_type DROP NOT NULL,
        ALTER COLUMN material_file_size DROP NOT NULL,
        ALTER COLUMN evaluation_score TYPE NUMERIC,
        ALTER COLUMN theory_score TYPE NUMERIC,
        ALTER COLUMN final_score TYPE NUMERIC;

      DO $$
      DECLARE
        c RECORD;
      BEGIN
        FOR c IN
          SELECT conname
          FROM pg_constraint
          WHERE conrelid = 'lecture_review_applications'::regclass
            AND contype = 'c'
            AND (
              pg_get_constraintdef(oid) ILIKE '%material_file_size%'
              OR pg_get_constraintdef(oid) ILIKE '%teaching_block%'
            )
        LOOP
          EXECUTE format('ALTER TABLE lecture_review_applications DROP CONSTRAINT IF EXISTS %I', c.conname);
        END LOOP;
      END $$;

      ALTER TABLE lecture_review_applications
        ADD CONSTRAINT chk_lra_material_file_size
          CHECK (material_file_size IS NULL OR (material_file_size > 0 AND material_file_size <= 104857600)),
        ADD CONSTRAINT chk_lra_teaching_block
          CHECK (teaching_block IS NULL OR teaching_block IN ('coding', 'art', 'robotics', 'age_4_plus'));
    `,
  },
  {
    name: 'V150_grading_rubrics_course_lines',
    version: 150,
    sql: `
      ALTER TABLE grading_rubrics
        ADD COLUMN IF NOT EXISTS applied_course_lines TEXT[] NOT NULL DEFAULT '{}'::text[];
    `,
  },
  {
    name: 'V151_salary_deals_tegl_plus_status',
    version: 151,
    sql: `
      ALTER TABLE salary_deals
        DROP CONSTRAINT IF EXISTS salary_deals_status_check;
      ALTER TABLE salary_deals
        ADD CONSTRAINT salary_deals_status_check CHECK (
          status IN (
            'pending',
            'tegl_approved',
            'tegl_rejected',
            'tegl_plus_approved',
            'tegl_plus_rejected',
            'admin_approved',
            'admin_rejected'
          )
        );
    `,
  },
  {
    name: 'V152_centers_tag_and_management',
    version: 152,
    sql: `
      -- Tái sử dụng bảng centers hiện có: chỉ thêm cột tag khu vực
      ALTER TABLE centers
        ADD COLUMN IF NOT EXISTS tag VARCHAR(100);

      CREATE INDEX IF NOT EXISTS idx_centers_tag
        ON centers (tag);

      -- Tự động gán tag khu vực cho các cơ sở hiện có theo danh sách chuẩn
      WITH tag_map(short_code, tag) AS (
        VALUES
          -- HCM1
          ('672A28PVT', 'HCM1'),
          ('261-263PXL', 'HCM1'),
          ('01TK', 'HCM1'),
          ('01QT', 'HCM1'),
          -- HCM2
          ('223NX', 'HCM2'),
          ('02SH', 'HCM2'),
          ('99LVV', 'HCM2'),
          ('120-122PVĐ', 'HCM2'),
          ('HCM-NDT', 'HCM2'),
          -- HCM3
          ('165-167NTT', 'HCM3'),
          ('490 PTB', 'HCM3'),
          ('343PNL', 'HCM3'),
          ('6183/2', 'HCM3'),
          ('39HTLO', 'HCM3'),
          ('1564367', 'HCM3'),
          -- HCM4
          ('322TT', 'HCM4'),
          ('414LBB', 'HCM4'),
          ('174TL', 'HCM4'),
          ('01TC', 'HCM4'),
          -- ONLINE
          ('DArt', 'ONLINE'),
          ('HCM-Online', 'ONLINE'),
          ('HN-ONLINE', 'ONLINE'),
          -- Tỉnh phía Nam
          ('153QTHD', 'Tỉnh phía Nam'),
          ('76NAN', 'Tỉnh phía Nam'),
          ('230ĐLBD', 'Tỉnh phía Nam'),
          ('205ALHP', 'Tỉnh phía Nam'),
          ('253PVT', 'Tỉnh phía Nam'),
          ('BD-TA', 'Tỉnh phía Nam'),
          -- Tỉnh Bắc
          ('299LTT', 'Tỉnh Bắc'),
          ('268TNH', 'Tỉnh Bắc'),
          ('70NVC', 'Tỉnh Bắc'),
          ('04HVT', 'Tỉnh Bắc'),
          ('01TP', 'Tỉnh Bắc'),
          ('1606AHV', 'Tỉnh Bắc'),
          ('01NVT', 'Tỉnh Bắc'),
          -- Tỉnh Trung
          ('67ĐLLN', 'Tỉnh Trung'),
          ('255-257HV', 'Tỉnh Trung'),
          ('DLLL', 'Tỉnh Trung'),
          -- HN1
          ('505MK', 'HN1'),
          ('KĐT VP', 'HN1'),
          ('10TP', 'HN1'),
          ('98NVC', 'HN1'),
          ('06NHT', 'HN1'),
          ('HN-VHRS', 'HN1'),
          ('176DC', 'HN1'),
          ('Oceanpark1', 'HN1'),
          ('102TP', 'HN1'),
          ('25LB', 'HN1'),
          -- HN2
          ('VHHN', 'HN2'),
          ('71NCT', 'HN2'),
          ('107NPS', 'HN2'),
          ('29T1HDT', 'HN2'),
          ('HN-VHSC', 'HN2'),
          ('HN-CL', 'HN2'),
          ('HN-NGĐ', 'HN2'),
          ('22CTC', 'HN2'),
          -- Mini Hub Bắc
          ('HN-GL', 'Mini Hub Bắc'),
          ('HN-DM', 'Mini Hub Bắc'),
          ('HN-ECP', 'Mini Hub Bắc'),
          ('169BĐ', 'Mini Hub Bắc'),
          ('309LTK', 'Mini Hub Bắc'),
          ('182NTMK', 'Mini Hub Bắc'),
          ('162VNG', 'Mini Hub Bắc'),
          -- Mini Hub Nam
          ('HCM-VHCP', 'Mini Hub Nam'),
          ('HCM-VHGP', 'Mini Hub Nam'),
          ('106LD', 'Mini Hub Nam'),
          ('40LT1', 'Mini Hub Nam'),
          ('45QL62', 'Mini Hub Nam'),
          ('HCM-MIZUKI', 'Mini Hub Nam'),
          ('MN-HCM-NDT-01', 'Mini Hub Nam'),
          ('MN-HCM-CTLGV', 'Mini Hub Nam')
      )
      UPDATE centers c
      SET tag = m.tag,
          updated_at = CURRENT_TIMESTAMP
      FROM tag_map m
      WHERE LOWER(BTRIM(c.short_code)) = LOWER(BTRIM(m.short_code))
        AND (c.tag IS NULL OR BTRIM(c.tag) = '');

      -- Fallback theo region cho các cơ sở khác (trừ testmail) nếu chưa có tag
      UPDATE centers
      SET tag = CASE UPPER(BTRIM(region))
          WHEN 'HCM 1' THEN 'HCM1'
          WHEN 'HCM 2' THEN 'HCM2'
          WHEN 'HCM 3' THEN 'HCM3'
          WHEN 'HCM 4' THEN 'HCM4'
          WHEN 'HN 1' THEN 'HN1'
          WHEN 'HN 2' THEN 'HN2'
          WHEN 'ONLINE' THEN 'ONLINE'
          WHEN 'TỈNH NAM' THEN 'Tỉnh phía Nam'
          WHEN 'TỈNH BẮC' THEN 'Tỉnh Bắc'
          WHEN 'TỈNH TRUNG' THEN 'Tỉnh Trung'
          ELSE tag
        END,
        updated_at = CURRENT_TIMESTAMP
      WHERE (tag IS NULL OR BTRIM(tag) = '')
        AND LOWER(BTRIM(COALESCE(short_code, ''))) <> 'testmail'
        AND region IS NOT NULL;

      -- Đăng ký màn hình Quản lý cơ sở (chỉ Super Admin được truy cập)
      INSERT INTO app_screens (route_path, label, group_name, sort_order, description, is_active)
      VALUES (
        '/admin/quan-ly-co-so',
        'Quản lý cơ sở (chỉ quản trị viên cấp cao)',
        'Hệ thống',
        27,
        'Quản lý danh sách cơ sở, tag khu vực và trạng thái hoạt động. Chỉ quản trị viên cấp cao được truy cập.',
        true
      )
      ON CONFLICT (route_path) DO NOTHING;
    `,
  },
  {
    name: 'V153_sync_leader_tegl_centers',
    version: 153,
    sql: `
      -- 1. Sửa các tài khoản gán SAI cơ sở (thay thế hoàn toàn manager_centers cũ)
      -- 1a. Nguyễn Trường Vũ (vunt1@mindx.net.vn - CL): HCM4 gồm Tên Lửa, Tây Thạnh, Lũy Bán Bích (không gồm Trường Chinh)
      DELETE FROM manager_centers
      WHERE user_id = (SELECT id FROM app_users WHERE LOWER(BTRIM(email)) = 'vunt1@mindx.net.vn' LIMIT 1);

      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN ('322TT', '414LBB', '174TL')
      WHERE LOWER(BTRIM(u.email)) = 'vunt1@mindx.net.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 1b. Huỳnh Hải Bằng (banghh@mindx.com.vn - CL): HCM1 (Phan Văn Trị, Tô Ký, Phan Xích Long) + Trường Chinh (HCM4)
      DELETE FROM manager_centers
      WHERE user_id = (SELECT id FROM app_users WHERE LOWER(BTRIM(email)) = 'banghh@mindx.com.vn' LIMIT 1);

      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN ('672A28PVT', '261-263PXL', '01TK', '01TC')
      WHERE LOWER(BTRIM(u.email)) = 'banghh@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      UPDATE teaching_leaders
      SET area = 'HCM 1',
          areas = '["HCM 1"]'::jsonb,
          center = 'HCM - Phan Văn Trị, HCM - 261-263 Phan Xích Long, HCM - 01 Tô Ký, HCM - 01 Trường Chinh',
          updated_at = CURRENT_TIMESTAMP
      WHERE LOWER(BTRIM(email)) = 'banghh@mindx.com.vn';

      -- 1c. Lê Hồng Quân (quanlh@mindx.com.vn - RL): chỉ còn HCM2 (gồm cả Nguyễn Duy Trinh), bỏ HCM3
      DELETE FROM manager_centers
      WHERE user_id = (SELECT id FROM app_users WHERE LOWER(BTRIM(email)) = 'quanlh@mindx.com.vn' LIMIT 1);

      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN ('223NX', '02SH', '99LVV', '120-122PVĐ', 'HCM-NDT')
      WHERE LOWER(BTRIM(u.email)) = 'quanlh@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      UPDATE teaching_leaders
      SET area = 'HCM 2',
          areas = '["HCM 2"]'::jsonb,
          center = 'HCM - 02 Song Hành, Nguyễn Duy Trinh, HCM - 223 Nguyễn Xí, Thủ Đức - 120-122 Phạm Văn Đồng, Thủ Đức - 99 Lê Văn Việt',
          updated_at = CURRENT_TIMESTAMP
      WHERE LOWER(BTRIM(email)) = 'quanlh@mindx.com.vn';

      -- 2. Gán cơ sở + thêm teaching_leaders cho các tài khoản CHƯA GÁN CƠ SỞ NÀO
      -- 2a. Huỳnh Minh Nhựt (nhuthm01@mindx.com.vn - RL): HCM3
      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN ('165-167NTT', '490 PTB', '343PNL', '6183/2', '39HTLO', '1564367')
      WHERE LOWER(BTRIM(u.email)) = 'nhuthm01@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      INSERT INTO teaching_leaders (code, full_name, email, role_code, role_name, center, courses, area, areas, status)
      VALUES ('nhuthm01', 'Huỳnh Minh Nhựt', 'nhuthm01@mindx.com.vn', 'RL', 'Robotic Leader', '', 'Robotics', 'HCM 3', '["HCM 3"]'::jsonb, 'Active')
      ON CONFLICT (code) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        email = EXCLUDED.email,
        role_code = EXCLUDED.role_code,
        role_name = EXCLUDED.role_name,
        courses = EXCLUDED.courses,
        area = EXCLUDED.area,
        areas = EXCLUDED.areas,
        status = 'Active',
        updated_at = CURRENT_TIMESTAMP;

      -- 2b. Vũ Trung Đức (ducvt01@mindx.com.vn - CL): HN1 (gồm Vinhomes Riverside)
      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN ('505MK', 'KĐT VP', '10TP', '98NVC', '06NHT', 'HN-VHRS', '176DC', 'Oceanpark1', '102TP', '25LB')
      WHERE LOWER(BTRIM(u.email)) = 'ducvt01@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      INSERT INTO teaching_leaders (code, full_name, email, role_code, role_name, center, courses, area, areas, status)
      VALUES ('ducvt01', 'Vũ Trung Đức', 'ducvt01@mindx.com.vn', 'CL', 'Coding Leader', '', 'Coding', 'HN 1', '["HN 1"]'::jsonb, 'Active')
      ON CONFLICT (code) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        email = EXCLUDED.email,
        role_code = EXCLUDED.role_code,
        role_name = EXCLUDED.role_name,
        courses = EXCLUDED.courses,
        area = EXCLUDED.area,
        areas = EXCLUDED.areas,
        status = 'Active',
        updated_at = CURRENT_TIMESTAMP;

      -- 2c. Vũ Vân Phương (phuongvv@mindx.com.vn - CL): HN2 (gồm Vinhomes Smart City, Ngoại Giao Đoàn, Đông Anh)
      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN ('VHHN', '71NCT', '107NPS', '29T1HDT', 'HN-VHSC', 'HN-CL', 'HN-NGĐ', '22CTC')
      WHERE LOWER(BTRIM(u.email)) = 'phuongvv@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      INSERT INTO teaching_leaders (code, full_name, email, role_code, role_name, center, courses, area, areas, status)
      VALUES ('phuongvv', 'Vũ Vân Phương', 'phuongvv@mindx.com.vn', 'CL', 'Coding Leader', '', 'Coding', 'HN 2', '["HN 2"]'::jsonb, 'Active')
      ON CONFLICT (code) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        email = EXCLUDED.email,
        role_code = EXCLUDED.role_code,
        role_name = EXCLUDED.role_name,
        courses = EXCLUDED.courses,
        area = EXCLUDED.area,
        areas = EXCLUDED.areas,
        status = 'Active',
        updated_at = CURRENT_TIMESTAMP;

      -- 2d. Trần Thị Minh Anh (anhttm01@mindx.com.vn - TC): bổ sung teaching_leaders HN2
      INSERT INTO teaching_leaders (code, full_name, email, role_code, role_name, center, courses, area, areas, status)
      VALUES ('anhttm01', 'Trần Thị Minh Anh', 'anhttm01@mindx.com.vn', 'TC', 'Teacher Coordinator', '', NULL, 'HN 2', '["HN 2"]'::jsonb, 'Active')
      ON CONFLICT (code) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        email = EXCLUDED.email,
        role_code = EXCLUDED.role_code,
        role_name = EXCLUDED.role_name,
        area = EXCLUDED.area,
        areas = EXCLUDED.areas,
        status = 'Active',
        updated_at = CURRENT_TIMESTAMP;

      -- 3. Bổ sung các cơ sở / khu vực / role còn THIẾU cho TEGL+, TEGL và Leader
      -- 3a. Hoàng Việt Hùng (hunghv@mindx.com.vn): thêm role TEGL+ và các cơ sở HN1/HN2 còn thiếu trong manager_centers
      INSERT INTO user_roles (user_id, role_code)
      SELECT u.id, 'TEGL+'
      FROM app_users u
      WHERE LOWER(BTRIM(u.email)) = 'hunghv@mindx.com.vn'
        AND EXISTS (SELECT 1 FROM roles WHERE role_code = 'TEGL+')
      ON CONFLICT (user_id, role_code) DO NOTHING;

      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN ('Oceanpark1', '102TP', '22CTC', '25LB')
      WHERE LOWER(BTRIM(u.email)) = 'hunghv@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 3b. Phạm Tiến Thịnh (thinhpt@mindx.com.vn): thêm TỈNH TRUNG vào teaching_leaders và đồng bộ manager_centers
      UPDATE teaching_leaders
      SET areas = '["TỈNH BẮC", "TỈNH TRUNG"]'::jsonb,
          center = 'Hải Phòng - 268 Trần Nguyên Hãn, Từ Sơn - Số 01 Nguyễn Văn Trỗi',
          updated_at = CURRENT_TIMESTAMP
      WHERE LOWER(BTRIM(email)) = 'thinhpt@mindx.com.vn';

      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.region IN ('TỈNH BẮC', 'TỈNH TRUNG') AND c.status = 'Active'
      WHERE LOWER(BTRIM(u.email)) = 'thinhpt@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 3c. Trần Huy Vũ (vuth@mindx.com.vn - TEGL+ HCM, Online, Tỉnh Nam, Mini Hub Nam): thêm Mini Hub Nam + Thuận An + 1564367 + 01QT, bỏ HN-ONLINE
      DELETE FROM manager_centers
      WHERE user_id = (SELECT id FROM app_users WHERE LOWER(BTRIM(email)) = 'vuth@mindx.com.vn' LIMIT 1)
        AND center_id = (SELECT id FROM centers WHERE short_code = 'HN-ONLINE' LIMIT 1);

      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN (
        'HCM-VHCP', 'HCM-VHGP', 'BD-TA', '106LD', '40LT1', '45QL62',
        'HCM-NDT', 'HCM-MIZUKI', 'MN-HCM-NDT-01', 'MN-HCM-CTLGV', '1564367', '01QT'
      )
      WHERE LOWER(BTRIM(u.email)) = 'vuth@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 3d. Cao Quang Sơn (soncq@mindx.com.vn - TEGL HCM2, HCM3 + 4 Mini Hub Nam): thêm Nguyễn Duy Trinh, Mizuki, 1564367
      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN ('HCM-NDT', 'HCM-MIZUKI', '1564367')
      WHERE LOWER(BTRIM(u.email)) = 'soncq@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 3e. Trần Văn Nghĩa (nghiatv@mindx.com.vn - TEGL ONLINE, Tỉnh phía Nam + 3 Mini Hub Nam)
      UPDATE teaching_leaders
      SET center = 'ONLINE, Tỉnh phía Nam',
          updated_at = CURRENT_TIMESTAMP
      WHERE LOWER(BTRIM(email)) = 'nghiatv@mindx.com.vn';

      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN (
        'DArt', 'HCM-Online',
        '153QTHD', '76NAN', '230ĐLBD', '205ALHP', '253PVT', 'BD-TA',
        '106LD', '40LT1', '45QL62'
      )
      WHERE LOWER(BTRIM(u.email)) = 'nghiatv@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 3f. Nguyễn Hồng Hà (hanh@mindx.com.vn - TEGL+ Tỉnh Bắc + Trung)
      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.region IN ('TỈNH BẮC', 'TỈNH TRUNG') AND c.status = 'Active'
      WHERE LOWER(BTRIM(u.email)) = 'hanh@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 3g. Nguyễn Hà Thanh (thanhnh@mindx.com.vn - AL HN1 & HN2): bổ sung HN 2 + các cơ sở MiniBU thuộc HN1/HN2
      UPDATE teaching_leaders
      SET areas = '["HN 1", "HN 2"]'::jsonb,
          updated_at = CURRENT_TIMESTAMP
      WHERE LOWER(BTRIM(email)) = 'thanhnh@mindx.com.vn';

      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN (
        '505MK', 'KĐT VP', '10TP', '98NVC', '06NHT', 'HN-VHRS', '176DC', 'Oceanpark1', '102TP', '25LB',
        'VHHN', '71NCT', '107NPS', '29T1HDT', 'HN-VHSC', 'HN-CL', 'HN-NGĐ', '22CTC'
      )
      WHERE LOWER(BTRIM(u.email)) = 'thanhnh@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 3h. Phùng Tiến Thưởng (thuongpt01@mindx.com.vn - RL HN1 & HN2): đồng bộ manager_centers gồm cả MiniBU HN1/HN2
      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN (
        '505MK', 'KĐT VP', '10TP', '98NVC', '06NHT', 'HN-VHRS', '176DC', 'Oceanpark1', '102TP', '25LB',
        'VHHN', '71NCT', '107NPS', '29T1HDT', 'HN-VHSC', 'HN-CL', 'HN-NGĐ', '22CTC'
      )
      WHERE LOWER(BTRIM(u.email)) = 'thuongpt01@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 3i. Hồ Anh Đức (ducha01@mindx.com.vn - TC HN1): đồng bộ manager_centers gồm cả Vinhomes Riverside
      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN (
        '505MK', 'KĐT VP', '10TP', '98NVC', '06NHT', 'HN-VHRS', '176DC', 'Oceanpark1', '102TP', '25LB'
      )
      WHERE LOWER(BTRIM(u.email)) = 'ducha01@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 3j. Nguyễn Gia Thịnh (thinhng@mindx.com.vn - CL HCM2): thêm Nguyễn Duy Trinh, sửa center bị ghi nhầm
      UPDATE teaching_leaders
      SET center = 'HCM - 02 Song Hành, Nguyễn Duy Trinh, HCM - 223 Nguyễn Xí, Thủ Đức - 120-122 Phạm Văn Đồng, Thủ Đức - 99 Lê Văn Việt',
          updated_at = CURRENT_TIMESTAMP
      WHERE LOWER(BTRIM(email)) = 'thinhng@mindx.com.vn';

      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code = 'HCM-NDT'
      WHERE LOWER(BTRIM(u.email)) = 'thinhng@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 3k. Thái Thị Hồng Đào (daotth@mindx.com.vn - AL HCM2 & HCM3): thêm Nguyễn Duy Trinh, 1564367
      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN ('HCM-NDT', '1564367')
      WHERE LOWER(BTRIM(u.email)) = 'daotth@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;

      -- 3l. Đồng bộ tường minh manager_centers cho các leader HCM1/HCM4/HCM3 khác
      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN ('672A28PVT', '261-263PXL', '01TK', '01QT', '322TT', '414LBB', '174TL', '01TC')
      WHERE LOWER(BTRIM(u.email)) IN ('baotc@mindx.com.vn', 'mydtt01@mindx.com.vn', 'binhttt@mindx.com.vn')
      ON CONFLICT (user_id, center_id) DO NOTHING;

      INSERT INTO manager_centers (user_id, center_id, assigned_by_email, assigned_at)
      SELECT u.id, c.id, 'system-sync-v153', CURRENT_TIMESTAMP
      FROM app_users u
      JOIN centers c ON c.short_code IN ('165-167NTT', '490 PTB', '343PNL', '6183/2', '39HTLO', '1564367')
      WHERE LOWER(BTRIM(u.email)) = 'hoangnh03@mindx.com.vn'
      ON CONFLICT (user_id, center_id) DO NOTHING;
    `,
  },
]

migrations.push({ name: 'hr_new_candidates_v154', version: 154, sql: NEW_CANDIDATES_SCHEMA })

migrations.push({
  name: 'V155_salary_deal_payroll_application',
  version: 155,
  sql: `
    ALTER TABLE salary_deals
      ADD COLUMN IF NOT EXISTS payroll_month VARCHAR(7) CHECK (payroll_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
      ADD COLUMN IF NOT EXISTS salary_applied_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS applied_teacher_code TEXT,
      ADD COLUMN IF NOT EXISTS previous_rate INTEGER,
      ADD COLUMN IF NOT EXISTS approved_rate INTEGER,
      ADD COLUMN IF NOT EXISTS previous_rank TEXT,
      ADD COLUMN IF NOT EXISTS approved_rank TEXT;
    CREATE INDEX IF NOT EXISTS idx_salary_deals_applied_teacher
      ON salary_deals (LOWER(applied_teacher_code), payroll_month)
      WHERE salary_applied_at IS NOT NULL;
  `,
})

migrations.push({
  name: 'V156_candidate_interviewer_email_delivery',
  version: 156,
  sql: `
    ALTER TABLE hr_candidate_email_sends
      DROP CONSTRAINT IF EXISTS hr_candidate_email_sends_email_type_check;
    ALTER TABLE hr_candidate_email_sends
      ADD CONSTRAINT hr_candidate_email_sends_email_type_check
      CHECK (email_type IN ('interview', 'interview_leader', 'pass', 'fail'));
  `,
})

migrations.push({
  name: 'V157_candidate_email_settings',
  version: 157,
  sql: `
    CREATE TABLE IF NOT EXISTS hr_candidate_email_settings (
      area TEXT PRIMARY KEY CHECK (area IN ('north', 'south')),
      version INTEGER NOT NULL CHECK (version > 0),
      contact JSONB NOT NULL,
      templates JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by_email TEXT NOT NULL
    );
  `,
})

migrations.push({
  name: 'V158_hr_recruitment_workflow',
  version: 158,
  sql: `
    ALTER TABLE hr_new_candidates ADD COLUMN IF NOT EXISTS phone VARCHAR(32) NOT NULL DEFAULT '';
    ALTER TABLE hr_training_sessions
      ADD COLUMN IF NOT EXISTS start_time TIME,
      ADD COLUMN IF NOT EXISTS end_time TIME,
      ADD COLUMN IF NOT EXISTS center_id INTEGER REFERENCES centers(id),
      ADD COLUMN IF NOT EXISTS location TEXT,
      ADD COLUMN IF NOT EXISTS mentor_code TEXT,
      ADD COLUMN IF NOT EXISTS mentor_name TEXT,
      ADD COLUMN IF NOT EXISTS mentor_email TEXT,
      ADD COLUMN IF NOT EXISTS training_mode TEXT NOT NULL DEFAULT 'offline',
      ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft';
    CREATE TABLE IF NOT EXISTS hr_standalone_email_deliveries (
      requested_by_email TEXT NOT NULL,
      request_id UUID NOT NULL,
      recipient VARCHAR(254) NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed', 'unknown')),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (requested_by_email, request_id, recipient)
    );
    CREATE TABLE IF NOT EXISTS hr_google_calendar_events (
      source_key TEXT PRIMARY KEY,
      calendar_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      event_url TEXT NOT NULL DEFAULT '',
      generated_meet_url TEXT NOT NULL DEFAULT '',
      event_revision TEXT NOT NULL DEFAULT '',
      synced_at TIMESTAMPTZ
    );
  `,
})

migrations.push({
  name: 'V159_hr_google_calendar_settings',
  version: 159,
  sql: `
    CREATE TABLE IF NOT EXISTS hr_google_calendar_settings (
      id SMALLINT PRIMARY KEY CHECK (id = 1),
      mode TEXT NOT NULL DEFAULT 'disabled' CHECK (mode IN ('oauth', 'apps-script', 'disabled')),
      connected_email VARCHAR(254) NOT NULL DEFAULT '',
      calendar_id TEXT NOT NULL DEFAULT '',
      calendar_name TEXT NOT NULL DEFAULT '',
      encrypted_refresh_token TEXT,
      apps_script_url TEXT NOT NULL DEFAULT '',
      encrypted_apps_script_secret TEXT,
      connected_by_email VARCHAR(254) NOT NULL DEFAULT '',
      connected_at TIMESTAMPTZ,
      last_verified_at TIMESTAMPTZ,
      last_verify_ok BOOLEAN,
      last_verify_error TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `,
})

migrations.push({
  name: 'V160_hr_google_calendar_oauth_client',
  version: 160,
  sql: `
    ALTER TABLE hr_google_calendar_settings
      ADD COLUMN IF NOT EXISTS oauth_client_id TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS encrypted_oauth_client_secret TEXT;
  `,
})

migrations.push({
  name: 'V161_hr_gen_public_links',
  version: 161,
  sql: `
    CREATE TABLE IF NOT EXISTS hr_gen_public_links (
      id SERIAL PRIMARY KEY,
      gen_id INTEGER NOT NULL UNIQUE REFERENCES hr_gen_catalog(id) ON DELETE CASCADE,
      token VARCHAR(64) NOT NULL UNIQUE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by_email VARCHAR(254) NOT NULL DEFAULT '',
      updated_by_email VARCHAR(254) NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_hr_gen_public_links_token ON hr_gen_public_links(token);
  `,
})

migrations.push({
  name: 'V162_dangky_lich_lam_co_so_linh_hoat',
  version: 162,
  sql: `
    ALTER TABLE dangky_lich_lam
      ADD COLUMN IF NOT EXISTS co_so_linh_hoat TEXT[] DEFAULT '{}';
  `,
})

migrations.push({
  name: 'V163_dangky_lich_lam_khoi_giang_day',
  version: 163,
  sql: `
    ALTER TABLE dangky_lich_lam
      ADD COLUMN IF NOT EXISTS khoi_giang_day TEXT[] DEFAULT '{}';
  `,
})

// ========== HÀM CHẠY MIGRATIONS ==========

let migrationRan = false

export async function runMigrations(
  pool: Pool,
): Promise<{ success: boolean; applied: string[]; errors: string[] }> {
  const applied: string[] = []
  const errors: string[] = []
  let client
  try {
    client = await pool.connect()
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS _migrations (
          id SERIAL PRIMARY KEY,
          name VARCHAR(255) NOT NULL UNIQUE,
          version INTEGER NOT NULL,
          applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `)
      const result = await client.query('SELECT name FROM _migrations')
      const appliedMigrations = new Set(
        result.rows.map((r: { name: string }) => r.name),
      )
      for (const migration of migrations) {
        if (appliedMigrations.has(migration.name)) continue
        try {
          await client.query('BEGIN')
          await client.query(migration.sql)
          await client.query(
            'INSERT INTO _migrations (name, version) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING',
            [migration.name, migration.version],
          )
          await client.query('COMMIT')
          applied.push(migration.name)
          console.log(
            `  ✅ Migration applied: ${migration.name} (v${migration.version})`,
          )
        } catch (err: unknown) {
          await client.query('ROLLBACK')
          const errorMessage = err instanceof Error ? err.message : String(err)
          const errorMsg = `Migration ${migration.name} failed: ${errorMessage}`
          errors.push(errorMsg)
          console.error(`  ❌ ${errorMsg}`)
        }
      }
      return { success: errors.length === 0, applied, errors }
    } finally {
      client.release()
    }
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err)
    console.error('❌ Migration system error:', errorMessage)
    return { success: false, applied, errors: [errorMessage] }
  }
}

export async function initDatabase(pool: Pool): Promise<void> {
  if (migrationRan) return
  migrationRan = true
  console.log('\n🔄 Running database migrations...')
  const result = await runMigrations(pool)
  if (result.applied.length === 0) {
    console.log('✅ Database is up to date. No new migrations.\n')
  } else {
    console.log(`✅ Applied ${result.applied.length} migration(s).\n`)
  }
  if (result.errors.length > 0) {
    console.warn(`⚠️ ${result.errors.length} migration(s) had errors.\n`)
  }
}

export { migrations }
