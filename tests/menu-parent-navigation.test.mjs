import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function loadModule(path, dependencies = {}) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: name => {
    assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
    return dependencies[name];
  } });
  return exports;
}
const adminPermissionRoutes = loadModule('../lib/admin-permission-routes.ts');
const hcOperationsAccess = loadModule('../lib/hc-operations-access.ts');
const lectureReviewCalendarAccess = loadModule('../lib/lecture-review-calendar-access.ts', {
  '@/lib/hc-operations-access': hcOperationsAccess,
});
const { getFilteredAdminMenuItems, checkHrefPermission } = loadModule('../lib/menu-permissions.ts', {
  '@/lib/admin-permission-routes': adminPermissionRoutes,
  '@/lib/hc-operations-access': hcOperationsAccess,
  '@/lib/lecture-review-calendar-access': lectureReviewCalendarAccess,
});
const { indexNavigationItems } = loadModule('../lib/navigation-search.ts');
const { SALARY_REQUEST_TABS } = loadModule('../lib/salary-request-tabs.ts');
const { ONBOARDING_VIDEO_STAGE_TABS } = loadModule('../lib/onboarding-video-stages.ts');
const { TEACHER_ONBOARDING_TABS } = loadModule('../lib/teacher-onboarding-tabs.ts');
const calendar = '/admin/hr-candidates/training-calendar';

test('salary registration and all three management tabs follow the same menu permissions in search', () => {
  const menu = [{ label: 'Lương và thưởng', submenu: [
    { label: 'Đăng ký lương và thưởng', href: '/admin/tao-deal-luong' },
    { label: 'Quản lý đăng ký lương & thưởng', href: '/admin/deal-luong', searchChildren: SALARY_REQUEST_TABS },
  ] }];
  const indexedFor = (permissions, userRoles = []) => indexNavigationItems(
    getFilteredAdminMenuItems(menu, { role: 'manager', isAdmin: true, permissions, userRoles }), [], () => null,
  );
  const leader = indexedFor(['/admin/tao-deal-luong'], ['CL']);
  assert.ok(leader.some((item) => item.label === 'Đăng ký lương và thưởng'));
  assert.ok(leader.some((item) => item.label === 'Quản lý đăng ký lương & thưởng'), 'leader can track submitted requests');
  const outsider = indexedFor(['/admin/tao-deal-luong'], ['HC']);
  assert.ok(!outsider.some((item) => item.href.startsWith('/admin/deal-luong')));
  assert.ok(!outsider.some((item) => item.href === '/admin/tao-deal-luong'));

  const reviewer = indexedFor(['/admin/deal-luong'], ['TEGL']);
  assert.ok(reviewer.some((item) => item.label === 'Quản lý đăng ký lương & thưởng'));
  for (const tab of SALARY_REQUEST_TABS) {
    assert.ok(reviewer.some((item) => item.label === tab.label && item.href === tab.href));
    assert.ok(leader.some((item) => item.label === tab.label && item.href === tab.href));
    assert.ok(!outsider.some((item) => item.href === tab.href));
  }
  assert.ok(!indexedFor(['/admin/tao-deal-luong'], ['TEGL+']).some((item) => item.href === '/admin/tao-deal-luong'));
  assert.equal(indexedFor([]).length, 0);
});
const manager = { role: 'manager', isAdmin: true, permissions: [calendar] };
const training = {
  label: 'Đào tạo đầu vào', href: '/admin/hr-candidates', submenu: [
    { label: 'Ứng viên', href: '/admin/hr-candidates' },
    { label: 'Lịch đào tạo', href: calendar },
  ],
};

test('a denied parent opens its first permitted child without granting parent access', () => {
  const [item] = getFilteredAdminMenuItems([training], manager);
  assert.equal(item.href, calendar);
  assert.equal(item.submenu.length, 1);
  assert.equal(checkHrefPermission('/admin/hr-candidates', manager), false);
  assert.equal(training.href, '/admin/hr-candidates', 'catalog must remain unchanged');
});

test('an allowed parent retains its original destination', () => {
  const [item] = getFilteredAdminMenuItems([training], { ...manager, permissions: ['/admin/hr-candidates'] });
  assert.equal(item.href, '/admin/hr-candidates');
  assert.equal(item.submenu.length, 2);
});

test('fallback searches recursively through submenu and grouped Dock items', () => {
  const menus = [{ label: 'Training', href: '/admin/training', submenu: [
    { groupLabel: 'Schedule', items: [training] },
  ] }];
  const [item] = getFilteredAdminMenuItems(menus, manager);
  assert.equal(item.href, calendar);
  assert.equal(item.submenu[0].items[0].href, calendar);
});

test('fallback uses the first allowed destination in catalog order', () => {
  const [item] = getFilteredAdminMenuItems([{ ...training, submenu: [
    { label: 'Denied', href: '/admin/denied' },
    { label: 'Calendar', href: calendar },
    { label: 'Portfolio', href: '/admin/portfolio' },
  ] }], { ...manager, permissions: [calendar, '/admin/portfolio'] });
  assert.equal(item.href, calendar);
});

test('heading-only groups retain their toggle behavior and inaccessible groups disappear', () => {
  const heading = { label: 'Training', submenu: [training] };
  assert.equal(getFilteredAdminMenuItems([heading], manager)[0].href, undefined);
  assert.equal(getFilteredAdminMenuItems([training], { ...manager, permissions: [] }).length, 0);
  assert.equal(getFilteredAdminMenuItems([training], null).length, 0);
});

test('super administrators retain the parent route', () => {
  assert.equal(getFilteredAdminMenuItems([training], { role: 'super_admin' })[0].href, '/admin/hr-candidates');
});

test('direct teacher onboarding tab and its three page tabs follow search permissions', () => {
  const teacherTab = {
    label: 'Đào tạo đầu vào', href: '/user/dao-tao-dau-vao',
    searchChildren: TEACHER_ONBOARDING_TABS,
  };
  const teacherSearch = indexNavigationItems([{ label: 'Đào tạo & Khảo thí', submenu: [teacherTab] }], [], () => null);
  const teacher = { role: 'teacher', email: 'teacher@mindx.vn' };
  const candidate = { role: 'candidate', email: 'candidate-1@candidate.local' };
  assert.ok(teacherSearch.some(item => item.label === teacherTab.label && checkHrefPermission(item.href, teacher)));
  assert.ok(!teacherSearch.some(item => item.label === teacherTab.label && checkHrefPermission(item.href, candidate)));
  for (const tab of TEACHER_ONBOARDING_TABS) {
    assert.ok(teacherSearch.some(item => item.label === tab.label && item.href === tab.href && checkHrefPermission(item.href, teacher)));
    assert.ok(!teacherSearch.some(item => item.label === tab.label && checkHrefPermission(item.href, candidate)));
  }
});

test('management library and video tabs use the same searchable destinations and grants', () => {
  const navigation = [{ label: 'Đào tạo đầu vào', submenu: [
    { label: 'Quản lý đào tạo', submenu: [
      {
        label: 'Thư viện video',
        href: '/admin/hr-onboarding/videos',
        searchChildren: ONBOARDING_VIDEO_STAGE_TABS,
      },
      { label: 'Thư viện đề', href: '/admin/hr-onboarding/exams' },
    ] },
  ] }];
  const granted = { role: 'manager', permissions: ['/admin/hr-onboarding/videos', '/admin/hr-candidates/input-training-tests'] };
  const denied = { role: 'manager', permissions: [] };
  const find = user => indexNavigationItems(getFilteredAdminMenuItems(navigation, user), [], () => null)
    .filter(item => checkHrefPermission(item.href, user));

  assert.equal(ONBOARDING_VIDEO_STAGE_TABS[0].id, 'teacher_onboarding');
  assert.equal(ONBOARDING_VIDEO_STAGE_TABS[0].label, 'Đào tạo đầu vào');
  assert.ok(!ONBOARDING_VIDEO_STAGE_TABS.some(tab => tab.label === 'Tất cả video' || tab.id === 'all'));

  assert.ok(find(granted).some(item => item.label === 'Thư viện video' && item.href === '/admin/hr-onboarding/videos'));
  assert.ok(!find(denied).some(item => item.label === 'Thư viện video'));

  for (const tab of ONBOARDING_VIDEO_STAGE_TABS) {
    assert.ok(find(granted).some(item => item.label === tab.label && item.href === tab.href));
    assert.ok(!find(denied).some(item => item.label === tab.label));
  }
  assert.ok(find(granted).some(item => item.keywords?.includes('Thư viện video')));
  assert.ok(!find(denied).some(item => item.keywords?.includes('Thư viện video')));
  assert.ok(find(granted).some(item => item.label === 'Thư viện đề' && item.href === '/admin/hr-onboarding/exams'));
  assert.ok(!find(denied).some(item => item.label === 'Thư viện đề'));
  for (const removed of ['Tất cả video', 'Cấu hình bảng điểm', 'Thư viện bài kiểm tra', 'Bộ câu hỏi đào tạo đầu vào']) {
    assert.ok(!find(granted).some(item => item.label === removed));
  }
});

test('the Kiểm tra công tab and navigation search follow reviewer assignment', () => {
  const menu = [{ label: 'Quản lý Giáo viên & Vận hành', submenu: [
    { href: '/admin/check-cong', label: 'Kiểm tra công' },
  ] }];
  const reviewer = { role: 'manager', isAdmin: true, canReviewCheckCong: true, permissions: [] };
  const unassigned = { role: 'manager', isAdmin: true, canReviewCheckCong: false, permissions: ['/admin/check-cong'] };
  const labels = items => items.flatMap(item => [item.label, ...labels(item.submenu || [])]);

  assert.ok(labels(getFilteredAdminMenuItems(menu, reviewer)).includes('Kiểm tra công'));
  assert.ok(!labels(getFilteredAdminMenuItems(menu, unassigned)).includes('Kiểm tra công'));
  assert.equal(checkHrefPermission('/admin/check-cong', reviewer), true);
  assert.equal(checkHrefPermission('/admin/check-cong', unassigned), false);
});

test('the dedicated HC account sees only the two requested navigation groups', () => {
  const hc = {
    email: 'hc@mindx.edu.vn',
    role: 'manager',
    isAdmin: true,
    userRoles: ['HC'],
    permissions: [
      '/admin/dang-ky-duyet-giang',
      '/admin/page2',
      '/admin/quan-ly-portfolio-giao-vien',
    ],
  };
  const menu = [
    {
      label: 'Quản lý Giáo viên & Vận hành',
      submenu: [
        { href: '/admin/dang-ky-duyet-giang', label: 'Đăng ký duyệt giảng' },
        { href: '/public/lich-duyet-giang', label: 'Lịch Duyệt Giảng' },
        { href: '/public/teaching-schedule', label: 'Lịch Làm Việc Cơ Sở' },
        { href: '/admin/quan-ly-portfolio-giao-vien', label: 'Portfolio Giáo Viên' },
      ],
    },
    {
      label: 'Tài Liệu Nội Bộ',
      submenu: [
        { label: 'Quy Trình, Quy Định', submenu: [
          { href: '/admin/page2', label: 'Xem Tài Liệu' },
          { href: '/admin/page2/manage', label: 'Quản Lý Tài Liệu' },
        ] },
      ],
    },
    { href: '/admin/dashboard', label: 'Dashboard' },
  ];

  const filtered = getFilteredAdminMenuItems(menu, hc);
  assert.deepEqual(
    Array.from(filtered, group => ({
      label: group.label,
      children: Array.from(group.submenu || [], child => ({
        label: child.label,
        href: child.href,
        children: Array.from(child.submenu || [], nested => nested.href),
      })),
    })),
    [
      {
        label: 'Quản lý Giáo viên & Vận hành',
        children: [
          { label: 'Lịch Duyệt Giảng', href: '/public/lich-duyet-giang', children: [] },
          { label: 'Lịch Làm Việc Cơ Sở', href: '/public/teaching-schedule', children: [] },
          { label: 'Portfolio Giáo Viên', href: '/admin/quan-ly-portfolio-giao-vien', children: [] },
        ],
      },
      {
        label: 'Tài Liệu Nội Bộ',
        children: [
          { label: 'Quy Trình, Quy Định', href: undefined, children: ['/admin/page2'] },
        ],
      },
    ],
  );
});

test('the HC work schedule remains active on monthly public routes', () => {
  assert.equal(hcOperationsAccess.isHcTeachingSchedulePath('/public/teaching-schedule'), true);
  assert.equal(hcOperationsAccess.isHcTeachingSchedulePath('/public/teaching-schedule/2026-11'), true);
  assert.equal(hcOperationsAccess.isHcTeachingSchedulePath('/public/lich-duyet-giang'), false);
});

test('teacher evaluations require an explicit screen grant for managers and admins', () => {
  const href = '/admin/phieu-danh-gia-giao-vien';
  for (const role of ['manager', 'admin']) {
    const account = { ...manager, role, userRoles: ['HOMINDX'] };
    assert.equal(checkHrefPermission(href, account), false);
    assert.equal(getFilteredAdminMenuItems([{ label: 'Evaluation', href }], account).length, 0);
    assert.equal(checkHrefPermission(href, { ...account, permissions: [href] }), true);
  }
});

test('assigned TC can see check-cong feedback without a separate screen grant', () => {
  const account = {
    role: 'manager',
    isAdmin: true,
    isActive: true,
    userRoles: ['TC'],
    canReviewCheckCong: true,
    permissions: [],
    assignedCenters: [
      { id: 1, short_code: '414LBB', full_name: 'HCM - 414 Lũy Bán Bích' },
    ],
  };
  const path = '/admin/check-cong?tab=feedback';
  assert.equal(checkHrefPermission(path, account), true);
  const menu = getFilteredAdminMenuItems([
    { label: 'Quản lý Giáo viên & Vận hành', submenu: [{ href: '/admin/check-cong', label: 'Kiểm tra công' }] },
  ], account);
  assert.equal(menu[0].submenu[0].label, 'Kiểm tra công');
  assert.equal(checkHrefPermission(path, { ...account, canReviewCheckCong: false }), false);
});

test('descriptive teacher profile URLs preserve legacy grants without granting sibling screens', () => {
  const user = { ...manager, permissions: ['/admin/page1'] };
  assert.equal(checkHrefPermission('/admin/ho-so-giao-vien?search=GV123', user), true);
  assert.equal(checkHrefPermission('/admin/page1', user), true);
  assert.equal(checkHrefPermission('/admin/ho-so-giao-vien', manager), false);
  assert.equal(checkHrefPermission('/admin/ho-so-giao-vien-extra', user), false);
  assert.equal(checkHrefPermission('/admin/page1', { ...user, permissions: ['/admin/ho-so-giao-vien'] }), true);
});

test('teacher evaluation catalog migrations never auto-grant user or role permissions', () => {
  const standalone = fs.readFileSync(new URL('../migrations/V115_teacher_evaluation_screen.sql', import.meta.url), 'utf8');
  const runtime = fs.readFileSync(new URL('../lib/migrations.ts', import.meta.url), 'utf8');
  const runtimeSql = runtime.split("name: 'V115_teacher_evaluation_screen'")[1].split("name: 'V116_")[0];
  for (const sql of [standalone, runtimeSql]) {
    assert.match(sql, /INSERT INTO app_screens/i);
    assert.doesNotMatch(sql, /INSERT INTO (?:app_permissions|role_permissions)/i);
  }
});

test('single Quản lý duyệt giảng menu item and its two page tabs follow grants and search', () => {
  const { LECTURE_REVIEW_TABS, isLectureReviewPath } = loadModule('../lib/lecture-review-tabs.ts');
  const buildNav = (user) => {
    const permitted = LECTURE_REVIEW_TABS.filter((tab) => checkHrefPermission(tab.href, user));
    return [{
      label: 'Quản lý Giáo viên & Vận hành',
      submenu: permitted.length > 0
        ? [{
            href: permitted[0].href,
            label: 'Quản lý duyệt giảng',
            searchChildren: permitted.map(({ label, href }) => ({ label, href })),
          }]
        : [],
    }];
  };

  const bothGranted = {
    role: 'manager',
    permissions: ['/admin/dang-ky-duyet-giang', '/admin/quan-ly-dang-ky-duyet-giang'],
  };
  const applicationsOnly = { role: 'manager', permissions: ['/admin/quan-ly-dang-ky-duyet-giang'] };
  const denied = { role: 'manager', permissions: [] };

  const searchFor = (user) =>
    indexNavigationItems(getFilteredAdminMenuItems(buildNav(user), user), [], () => null)
      .filter((item) => checkHrefPermission(item.href, user));

  const fullResults = searchFor(bothGranted);
  assert.ok(fullResults.some((i) => i.href === '/admin/dang-ky-duyet-giang' && i.label === 'Quản lý duyệt giảng' && i.keywords?.includes('Đăng ký')));
  assert.ok(fullResults.some((i) => i.href === '/admin/quan-ly-dang-ky-duyet-giang' && i.label === 'Phiếu duyệt giảng' && i.keywords?.includes('Quản lý duyệt giảng')));

  const partialResults = searchFor(applicationsOnly);
  assert.equal(partialResults.length, 1);
  assert.equal(partialResults[0].href, '/admin/quan-ly-dang-ky-duyet-giang');
  assert.ok(partialResults[0].keywords?.includes('Phiếu duyệt giảng'));

  assert.equal(searchFor(denied).length, 0);

  assert.equal(isLectureReviewPath('/admin/dang-ky-duyet-giang'), true);
  assert.equal(isLectureReviewPath('/admin/quan-ly-dang-ky-duyet-giang'), true);
  assert.equal(isLectureReviewPath('/admin/quan-ly-dang-ky-duyet-giang/42/cham-diem'), true);
  assert.equal(isLectureReviewPath('/admin/ho-so-giao-vien'), false);
});
