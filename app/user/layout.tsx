"use client";

import AppLayout from "@/components/AppLayout";
import UserFeedbackWidget from "@/components/feedback/UserFeedbackWidget";
import { TaOnboardingBanner } from "@/components/onboarding/TaOnboardingBanner";
import { AdminPortfolioFeaturePopup } from "@/components/portfolio/AdminPortfolioFeaturePopup";

export default function UserLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AppLayout requireAuth={true} requireAdmin={false} redirectPath="/login">
      <AdminPortfolioFeaturePopup />
      <TaOnboardingBanner />
      {children}
      <UserFeedbackWidget />
    </AppLayout>
  );
}
