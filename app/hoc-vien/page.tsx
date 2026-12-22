import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { STUDENT_HOMEWORK_SESSION, verifyHomeworkStudent } from '@/lib/homework-student-session';
import { StudentHomework } from './student-homework';

export const metadata: Metadata = {
  title: 'Bài tập về nhà · TPS Học viên',
  description: 'Cổng làm bài tập về nhà đồng bộ Denise dành cho học viên MindX.',
};

export default async function StudentPage() {
  const cookieStore = await cookies();
  const student = await verifyHomeworkStudent(cookieStore.get(STUDENT_HOMEWORK_SESSION)?.value);
  if (!student) {
    const h = await headers();
    const host = (h.get('x-forwarded-host') || h.get('host') || '').toLowerCase();
    const isStudentHost = host.startsWith('student.');
    redirect(isStudentHost ? '/dang-nhap' : '/hoc-vien/dang-nhap');
  }
  return <StudentHomework name={student.name} email={student.email} />;
}
