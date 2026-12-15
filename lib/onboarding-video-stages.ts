export const ONBOARDING_VIDEO_STAGE_TABS = [
  { id: 'teacher_onboarding', label: 'Đào tạo đầu vào', href: '/admin/hr-onboarding/videos?stage=teacher_onboarding' },
  { id: 'centralized_training', label: 'Đào tạo tập trung', href: '/admin/hr-onboarding/videos?stage=centralized_training' },
  { id: 'pedagogy_training', label: 'Tập huấn sư phạm', href: '/admin/hr-onboarding/videos?stage=pedagogy_training' },
] as const

export type OnboardingVideoStage = (typeof ONBOARDING_VIDEO_STAGE_TABS)[number]['id']
export type OnboardingVideoStageFilter = OnboardingVideoStage

export const DEFAULT_ONBOARDING_VIDEO_STAGE: OnboardingVideoStage = 'teacher_onboarding'

export const ONBOARDING_VIDEO_STAGES: readonly OnboardingVideoStage[] = [
  'teacher_onboarding', 'centralized_training', 'pedagogy_training',
]
