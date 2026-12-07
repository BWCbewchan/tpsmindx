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
const { getFilteredAdminMenuItems, checkHrefPermission, canAccessK12LeaderDocs } = loadModule('../lib/menu-permissions.ts', {
  '@/lib/admin-permission-routes': adminPermissionRoutes,
  '@/lib/hc-operations-access': hcOperationsAccess,
  '@/lib/lecture-review-calendar-access': lectureReviewCalendarAccess,
});
const calendar = '/admin/hr-candidates/training-calendar';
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

test('leader procedure docs move to manager sidebar and deny teachers, candidates, and ungranted accounts', () => {
  const teacher = { email: 'gv@mindx.edu.vn', role: 'teacher', isAdmin: false, isActive: true, permissions: [], userRoles: [] };
  const candidate = { email: 'candidate-12@candidate.local', role: 'candidate', isActive: true, permissions: [], userRoles: [] };
  const inactiveLeader = { email: 'lead@mindx.edu.vn', role: 'manager', isActive: false, permissions: [], userRoles: ['LEADER'] };
  const hrWithoutGrant = { email: 'hr@mindx.edu.vn', role: 'hr', isAdmin: true, isActive: true, permissions: ['/admin/hr-candidates'], userRoles: ['HR'] };
  const hcAccount = { email: 'hc@mindx.edu.vn', role: 'manager', isAdmin: true, isActive: true, permissions: ['/admin/page2'], userRoles: ['HC'] };
  const manager = { email: 'ql@mindx.edu.vn', role: 'manager', isAdmin: true, isActive: true, permissions: [], userRoles: [] };
  const te = { email: 'te@mindx.edu.vn', role: 'teacher', isAdmin: true, isActive: true, permissions: [], userRoles: ['TE'] };
  const tegl = { email: 'tegl@mindx.edu.vn', role: 'teacher', isAdmin: true, isActive: true, permissions: [], userRoles: ['TEGL'] };
  const grantedUser = { email: 'special@mindx.edu.vn', role: 'hr', isAdmin: true, isActive: true, permissions: ['/admin/quy-trinh-quy-dinh-leader'], userRoles: [] };

  const adminDocsMenu = [
    {
      label: 'Tài liệu nội bộ',
      submenu: [
        {
          label: 'Quy Trình, Quy Định K12 Teaching - Leader/TE/TC',
          submenu: [
            { href: '/admin/quy-trinh-quy-dinh-leader', label: 'Xem Tài Liệu' },
            { href: '/admin/quy-trinh-quy-dinh-leader/manage', label: 'Quản Lý Tài Liệu' },
          ],
        },
      ],
    },
  ];

  // Teacher /user route is closed; only teacher docs remain available on /user.
  assert.equal(checkHrefPermission('/user/quy-trinh-quy-dinh-leader', teacher), false);
  assert.equal(checkHrefPermission('/user/quy-trinh-quy-dinh-leader', te), false);
  assert.equal(checkHrefPermission('/user/quy-trinh-quy-dinh', teacher), true);

  // Denied users cannot view or find Leader docs in manager navigation.
  for (const denied of [teacher, candidate, inactiveLeader, hrWithoutGrant, hcAccount]) {
    assert.equal(canAccessK12LeaderDocs(denied), false);
    assert.equal(checkHrefPermission('/admin/quy-trinh-quy-dinh-leader', denied), false);
    assert.equal(getFilteredAdminMenuItems(adminDocsMenu, denied).length, 0);
  }

  // Authorized managers/leaders see "Xem Tài Liệu" under Leader/TE/TC in manager sidebar, without "Quản Lý Tài Liệu".
  for (const allowed of [manager, te, tegl, grantedUser]) {
    assert.equal(canAccessK12LeaderDocs(allowed), true);
    assert.equal(checkHrefPermission('/admin/quy-trinh-quy-dinh-leader', allowed), true);
    assert.equal(checkHrefPermission('/admin/quy-trinh-quy-dinh-leader/manage', allowed), false);
    const filtered = getFilteredAdminMenuItems(adminDocsMenu, allowed);
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].submenu[0].label, 'Quy Trình, Quy Định K12 Teaching - Leader/TE/TC');
    assert.deepEqual(
      Array.from(filtered[0].submenu[0].submenu, (item) => item.href),
      ['/admin/quy-trinh-quy-dinh-leader'],
    );
  }
});

test('manager sidebar exposes both K12 Teaching and Leader docs (with view + manage for super_admin) while teacher sidebar keeps only K12 docs', () => {
  const sidebarSource = fs.readFileSync(new URL('../components/sidebar.tsx', import.meta.url), 'utf8');
  const dockSource = fs.readFileSync(new URL('../components/dock-nav.tsx', import.meta.url), 'utf8');

  for (const source of [sidebarSource, dockSource]) {
    assert.match(source, /href:\s*['"]\/admin\/page2['"]/);
    assert.match(source, /href:\s*['"]\/admin\/page2\/manage['"]/);
    assert.match(source, /href:\s*['"]\/admin\/quy-trinh-quy-dinh-leader['"]/);
    assert.match(source, /href:\s*['"]\/admin\/quy-trinh-quy-dinh-leader\/manage['"]/);
    assert.doesNotMatch(source, /href:\s*['"]\/user\/quy-trinh-quy-dinh-leader['"]/);
    assert.match(source, /href:\s*['"]\/user\/quy-trinh-quy-dinh['"]/);
  }

  const superAdmin = { email: 'sa@mindx.edu.vn', role: 'super_admin', isAdmin: true, isActive: true, permissions: [], userRoles: [] };
  const managerDocsMenu = [
    {
      label: 'Tài liệu nội bộ',
      submenu: [
        {
          label: 'Quy Trình, Quy Định (K12 Teaching)',
          submenu: [
            { href: '/admin/page2', label: 'Xem Tài Liệu K12' },
            { href: '/admin/page2/manage', label: 'Quản Lý Tài Liệu K12' },
          ],
        },
        {
          label: 'Quy Trình, Quy Định (Leader/TE/TC)',
          submenu: [
            { href: '/admin/quy-trinh-quy-dinh-leader', label: 'Xem Tài Liệu Leader/TE/TC' },
            { href: '/admin/quy-trinh-quy-dinh-leader/manage', label: 'Quản Lý Tài Liệu Leader/TE/TC' },
          ],
        },
      ],
    },
  ];
  const filteredForSuperAdmin = getFilteredAdminMenuItems(managerDocsMenu, superAdmin);
  assert.equal(filteredForSuperAdmin.length, 1);
  assert.deepEqual(
    filteredForSuperAdmin[0].submenu.map((group) => ({
      label: group.label,
      hrefs: group.submenu.map((item) => item.href),
    })),
    [
      { label: 'Quy Trình, Quy Định (K12 Teaching)', hrefs: ['/admin/page2', '/admin/page2/manage'] },
      { label: 'Quy Trình, Quy Định (Leader/TE/TC)', hrefs: ['/admin/quy-trinh-quy-dinh-leader', '/admin/quy-trinh-quy-dinh-leader/manage'] },
    ],
  );
});
