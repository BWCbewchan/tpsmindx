import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function loadModule(path, dependencies = {}) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    require: (name) => {
      assert.ok(name in dependencies, `Unexpected dependency: ${name}`)
      return dependencies[name]
    },
  })
  return exports
}

const adminPermissionRoutes = loadModule('../lib/admin-permission-routes.ts')
const hcOperationsAccess = loadModule('../lib/hc-operations-access.ts')
const lectureReviewCalendarAccess = loadModule('../lib/lecture-review-calendar-access.ts', {
  '@/lib/hc-operations-access': hcOperationsAccess,
})
const {
  TEACHER_AVAILABILITY_MANAGEMENT_PATH,
  canAccessTeacherAvailabilityManagement,
  getFilteredAdminMenuItems,
  checkHrefPermission,
} = loadModule('../lib/menu-permissions.ts', {
  '@/lib/admin-permission-routes': adminPermissionRoutes,
  '@/lib/hc-operations-access': hcOperationsAccess,
  '@/lib/lecture-review-calendar-access': lectureReviewCalendarAccess,
})
const { indexNavigationItems } = loadModule('../lib/navigation-search.ts')

test('Quản lý lịch rảnh giáo viên is strictly limited to TE, TC and super_admin in menu and search', () => {
  const route = TEACHER_AVAILABILITY_MANAGEMENT_PATH
  assert.equal(route, '/admin/page4/quan-ly-lich-lam-viec')

  const sidebarSource = fs.readFileSync(new URL('../components/sidebar.tsx', import.meta.url), 'utf8')
  const dockSource = fs.readFileSync(new URL('../components/dock-nav.tsx', import.meta.url), 'utf8')
  const searchSource = fs.readFileSync(new URL('../components/GlobalSearch.tsx', import.meta.url), 'utf8')

  assert.ok(sidebarSource.includes('TEACHER_AVAILABILITY_MANAGEMENT_PATH'), 'sidebar includes route')
  assert.ok(dockSource.includes('TEACHER_AVAILABILITY_MANAGEMENT_PATH'), 'dock-nav includes route')
  assert.ok(searchSource.includes('TEACHER_AVAILABILITY_MANAGEMENT_PATH'), 'GlobalSearch includes route')

  const navigation = [
    {
      label: 'Quản lý Giáo viên & Vận hành',
      submenu: [
        { href: '/admin/schedule', label: 'Đăng ký lịch làm việc' },
        { href: route, label: 'Quản lý lịch rảnh giáo viên' },
      ],
    },
  ]

  const searchFor = (user) =>
    indexNavigationItems(
      getFilteredAdminMenuItems(navigation, user),
      [],
      () => null,
    ).filter((item) => checkHrefPermission(item.href, user))

  const authorizedUsers = [
    { label: 'super_admin', role: 'super_admin', isAdmin: true, userRoles: [], permissions: [] },
    { label: 'TE', role: 'manager', isAdmin: true, userRoles: ['TE'], permissions: [] },
    { label: 'TC', role: 'manager', isAdmin: true, userRoles: ['TC'], permissions: [] },
    { label: 'TE lowercase', role: 'manager', isAdmin: true, userRoles: ['te'], permissions: [] },
  ]

  const unauthorizedUsers = [
    { label: 'admin with explicit grant', role: 'admin', isAdmin: true, userRoles: ['ADMIN'], permissions: [route] },
    { label: 'TEGL with explicit grant', role: 'manager', isAdmin: true, userRoles: ['TEGL'], permissions: [route] },
    { label: 'TEGL+ with explicit grant', role: 'manager', isAdmin: true, userRoles: ['TEGL+'], permissions: [route] },
    { label: 'CL with explicit grant', role: 'manager', isAdmin: true, userRoles: ['CL'], permissions: [route] },
    { label: 'HR with explicit grant', role: 'manager', isAdmin: true, userRoles: ['HR'], permissions: [route] },
    { label: 'regular teacher', role: 'teacher', isAdmin: false, userRoles: [], permissions: [route] },
    { label: 'inactive TE', role: 'manager', isAdmin: true, isActive: false, userRoles: ['TE'], permissions: [route] },
    { label: 'candidate', role: 'candidate', email: 'candidate-1@candidate.local', isAdmin: false, userRoles: ['TE'], permissions: [route] },
  ]

  for (const user of authorizedUsers) {
    assert.equal(canAccessTeacherAvailabilityManagement(user), true, `${user.label} should be allowed`)
    assert.equal(checkHrefPermission(route, user), true, `${user.label} href should be allowed`)
    const results = searchFor(user)
    assert.ok(
      results.some((item) => item.label === 'Quản lý lịch rảnh giáo viên' && item.href === route),
      `${user.label} must find Quản lý lịch rảnh giáo viên in search`,
    )
  }

  for (const user of unauthorizedUsers) {
    assert.equal(canAccessTeacherAvailabilityManagement(user), false, `${user.label} should be denied`)
    assert.equal(checkHrefPermission(route, user), false, `${user.label} href should be denied`)
    const results = searchFor(user)
    assert.ok(
      !results.some((item) => item.label === 'Quản lý lịch rảnh giáo viên' || item.href === route),
      `${user.label} must NOT see Quản lý lịch rảnh giáo viên in search`,
    )
  }
})
