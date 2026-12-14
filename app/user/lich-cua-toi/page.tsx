'use client';

import { useState } from 'react';
import { useQueryState } from '@/lib/use-query-state';
import { PageContainer } from '@/components/PageContainer';
import { Tabs } from '@/components/Tabs';

import TabLichHoatDong from './components/TabLichHoatDong';
import TabNhanLop from './components/TabNhanLop';
import TabXinNghi from './components/TabXinNghi';
import TabLichLopHoc from './components/TabLichLopHoc';
import TabOfficeHours from './components/TabOfficeHours';

const TAB_IDS = ['lich', 'lich-lop-hoc', 'xin-nghi', 'nhan-lop', 'office-hours'] as const;
type TabId = (typeof TAB_IDS)[number];

export default function LichCuaToiPage() {
  const [activeTab, setActiveTab] = useQueryState<TabId>('tab', 'lich', {
    values: ['lich', 'lich-lop-hoc', 'xin-nghi', 'nhan-lop', 'office-hours'],
    history: 'push',
  });
  const [pendingLeaveDate, setPendingLeaveDate] = useState<string | null>(null);
  const [openLeaveModal, setOpenLeaveModal] = useState(false);

  const tabs = [
    { id: 'lich', label: 'Lịch hoạt động' },
    { id: 'lich-lop-hoc', label: 'Lịch lớp học' },
    { id: 'xin-nghi', label: 'Xin nghỉ' },
    { id: 'nhan-lop', label: 'Nhận lớp' },
    { id: 'office-hours', label: 'Office Hours' },
  ];

  const handleTabChange = (id: string) => {
    setActiveTab(id as TabId);
    if (id !== 'xin-nghi') {
      setOpenLeaveModal(false);
    }
  };

  const handleOpenLeaveRequest = (dateStr: string) => {
    setPendingLeaveDate(dateStr);
    setOpenLeaveModal(true);
    setActiveTab('xin-nghi');
  };

  return (
    <PageContainer
      title="Lịch của tôi"
      description="Quản lý lịch cá nhân, lịch lớp học, yêu cầu xin nghỉ, nhận lớp dạy thay và Office Hours."
      padding="md"
    >
      <div className="relative -mx-4 px-4 sm:mx-0 sm:px-0">
        <Tabs
          tabs={tabs}
          activeTab={activeTab}
          onChange={handleTabChange}
        />
      </div>

      <div className="mt-4 sm:mt-6">
        {activeTab === 'lich' && (
          <TabLichHoatDong onOpenLeaveRequest={handleOpenLeaveRequest} />
        )}
        {activeTab === 'lich-lop-hoc' && <TabLichLopHoc />}
        {activeTab === 'xin-nghi' && (
          <TabXinNghi
            embedded
            initialLeaveDate={pendingLeaveDate}
            externalOpen={openLeaveModal}
            onCreated={() => {
              setOpenLeaveModal(false);
              setPendingLeaveDate(null);
            }}
          />
        )}
        {activeTab === 'nhan-lop' && <TabNhanLop />}
        {activeTab === 'office-hours' && <TabOfficeHours />}
      </div>
    </PageContainer>
  );
}