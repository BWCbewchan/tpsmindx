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

function literalProperty(object, name) {
  const property = object.properties.find(
    (item) => ts.isPropertyAssignment(item) && item.name.getText() === name,
  )
  return property && ts.isStringLiteral(property.initializer)
    ? property.initializer.text
    : undefined
}

function systemGroupTabs(sourcePath, variableName, groupLabel) {
  const source = fs.readFileSync(new URL(sourcePath, import.meta.url), 'utf8')
  const file = ts.createSourceFile(
    sourcePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
  let menu
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === variableName) {
      menu = node.initializer
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  if (menu && ts.isCallExpression(menu) && ts.isArrowFunction(menu.arguments[0])) {
    menu = menu.arguments[0].body
  }
  assert.ok(menu && ts.isArrayLiteralExpression(menu), `${variableName} array exists`)
  const group = menu.elements.find(
    (item) =>
      ts.isObjectLiteralExpression(item) &&
      literalProperty(item, 'label') === groupLabel,
  )
  assert.ok(group, `${groupLabel} group exists`)
  let submenu = group.properties.find(
    (item) => ts.isPropertyAssignment(item) && item.name.getText(file) === 'submenu',
  )?.initializer
  if (submenu && ts.isAsExpression(submenu)) submenu = submenu.expression
  assert.ok(submenu && ts.isArrayLiteralExpression(submenu), 'submenu array exists')
  return submenu.elements.filter(ts.isObjectLiteralExpression).map((item) => ({
    label: literalProperty(item, 'label'),
    href: literalProperty(item, 'href'),
  }))
}

const adminPermissionRoutes = loadModule('../lib/admin-permission-routes.ts')
const hcOperationsAccess = loadModule('../lib/hc-operations-access.ts')
const lectureReviewCalendarAccess = loadModule('../lib/lecture-review-calendar-access.ts', {
  '@/lib/hc-operations-access': hcOperationsAccess,
})
const { getFilteredAdminMenuItems, checkHrefPermission } = loadModule(
  '../lib/menu-permissions.ts',
  {
    '@/lib/admin-permission-routes': adminPermissionRoutes,
    '@/lib/hc-operations-access': hcOperationsAccess,
    '@/lib/lecture-review-calendar-access': lectureReviewCalendarAccess,
  },
)
const { indexNavigationItems } = loadModule('../lib/navigation-search.ts')

test('Quản lý cơ sở appears directly below Quản lý tài khoản and is super_admin only in menu and search', () => {
  const route = '/admin/quan-ly-co-so'
  const menus = [
    systemGroupTabs('../components/sidebar.tsx', 'adminMenuItems', 'Cấu Hình Hệ Thống'),
    systemGroupTabs('../components/dock-nav.tsx', 'rawAdminDesktopItems', 'Hệ thống'),
  ]

  const searchFor = (navigation, user) =>
    indexNavigationItems(
      getFilteredAdminMenuItems(navigation, user),
      [],
      () => null,
    ).filter((item) => checkHrefPermission(item.href, user))

  const superAdmin = { role: 'super_admin', isAdmin: true, permissions: [] }
  const adminWithExplicitGrant = {
    role: 'admin',
    isAdmin: true,
    permissions: [route, '/admin/user-management'],
  }
  const managerWithExplicitGrant = {
    role: 'manager',
    isAdmin: true,
    permissions: [route],
  }
  const teacher = { role: 'teacher', isAdmin: false, permissions: [] }

  for (const tabs of menus) {
    const index = tabs.findIndex((item) => item.href === route)
    assert.ok(index > 0, 'Quản lý cơ sở exists in submenu')
    assert.equal(tabs[index - 1].href, '/admin/user-management')
    assert.equal(tabs[index].label, 'Quản lý cơ sở')

    const navigation = [{ label: 'Cấu Hình Hệ Thống', submenu: tabs }]

    assert.ok(
      searchFor(navigation, superAdmin).some(
        (item) => item.label === 'Quản lý cơ sở' && item.href === route,
      ),
      'super_admin finds Quản lý cơ sở by displayed name',
    )
    for (const unauthorized of [
      adminWithExplicitGrant,
      managerWithExplicitGrant,
      teacher,
    ]) {
      assert.ok(
        !searchFor(navigation, unauthorized).some(
          (item) => item.label === 'Quản lý cơ sở' || item.href === route,
        ),
        `${unauthorized.role} must not see Quản lý cơ sở in search`,
      )
    }
  }

  assert.equal(checkHrefPermission(route, superAdmin), true)
  assert.equal(checkHrefPermission(`${route}/123`, superAdmin), true)
  assert.equal(checkHrefPermission(route, adminWithExplicitGrant), false)
  assert.equal(checkHrefPermission(route, managerWithExplicitGrant), false)
  assert.equal(checkHrefPermission(route, teacher), false)
})
