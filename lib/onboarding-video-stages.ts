export const ONBOARDING_VIDEO_STAGE_TABS = [
  { id: 'all', label: 'Tất cả video', href: '/admin/hr-onboarding/videos' },
  { id: 'centralized_training', label: 'Đào tạo tập trung', href: '/admin/hr-onboarding/videos?stage=centralized_training' },
  { id: 'pedagogy_training', label: 'Tập huấn sư phạm', href: '/admin/hr-onboarding/videos?stage=pedagogy_training' },
  { id: 'teacher_onboarding', label: 'Đào tạo đầu vào', href: '/admin/hr-onboarding/videos?stage=teacher_onboarding' },
] as const

export type OnboardingVideoStage = Exclude<(typeof ONBOARDING_VIDEO_STAGE_TABS)[number]['id'], 'all'>
export type OnboardingVideoStageFilter = (typeof ONBOARDING_VIDEO_STAGE_TABS)[number]['id']

export const ONBOARDING_VIDEO_STAGES: readonly OnboardingVideoStage[] = [
  'centralized_training', 'pedagogy_training', 'teacher_onboarding',
]
