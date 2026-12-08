export const TEACHER_ONBOARDING_TABS = [
  { id: 'lessons', label: 'Bài học đầu vào', href: '/user/dao-tao-dau-vao?tab=lessons' },
  { id: 'stats', label: 'Thống kê điểm số', href: '/user/dao-tao-dau-vao?tab=stats' },
  { id: 'exam', label: 'Bài kiểm tra', href: '/user/dao-tao-dau-vao?tab=exam' },
] as const

export type TeacherOnboardingTab = (typeof TEACHER_ONBOARDING_TABS)[number]['id']
