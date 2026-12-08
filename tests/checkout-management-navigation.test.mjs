import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function loadModule(path, dependencies = {}) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    require: name => {
      assert.ok(name in dependencies, `Unexpected dependency: ${name}`)
      return dependencies[name]
    },
  })
  return exports
}

function literalProperty(object, name) {
  const property = object.properties.find(item =>
    ts.isPropertyAssignment(item) && item.name.getText() === name)
  return property && ts.isStringLiteral(property.initializer)
    ? property.initializer.text
    : undefined
}

function teacherOperationsTabs(sourcePath, variableName, groupLabel) {
  const source = fs.readFileSync(new URL(sourcePath, import.meta.url), 'utf8')
  const file = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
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
  assert.ok(menu && ts.isArrayLiteralExpression(menu), 'management sidebar menu exists')
  const group = menu.elements.find(item =>
    ts.isObjectLiteralExpression(item) && literalProperty(item, 'label') === groupLabel)
  assert.ok(group, 'teacher and operations group exists')
  let submenu = group.properties.find(item =>
    ts.isPropertyAssignment(item) && item.name.getText(file) === 'submenu')?.initializer
  if (submenu && ts.isAsExpression(submenu)) submenu = submenu.expression
  assert.ok(submenu && ts.isArrayLiteralExpression(submenu), 'teacher and operations tabs exist')
  return submenu.elements.filter(ts.isObjectLiteralExpression).map(item => ({
    label: literalProperty(item, 'label'),
    href: literalProperty(item, 'href'),
  }))
}

const adminPermissionRoutes = loadModule('../lib/admin-permission-routes.ts')
const hcOperationsAccess = loadModule('../lib/hc-operations-access.ts')
const lectureReviewCalendarAccess = loadModule('../lib/lecture-review-calendar-access.ts', {
  '@/lib/hc-operations-access': hcOperationsAccess,
})
const { getFilteredAdminMenuItems, checkHrefPermission } = loadModule('../lib/menu-permissions.ts', {
  '@/lib/admin-permission-routes': adminPermissionRoutes,
  '@/lib/hc-operations-access': hcOperationsAccess,
  '@/lib/lecture-review-calendar-access': lectureReviewCalendarAccess,
})
const { indexNavigationItems } = loadModule('../lib/navigation-search.ts')

test('management sidebar and search show the experience form tab only with its grant', () => {
  const route = '/admin/quan-ly-phieu-trai-nghiem'
  const menus = [
    teacherOperationsTabs('../components/sidebar.tsx', 'adminMenuItems', 'Quản lý Giáo viên & Vận hành'),
    teacherOperationsTabs('../components/dock-nav.tsx', 'rawAdminDesktopItems', 'Giáo viên'),
  ]
  const searchFor = (navigation, user) => indexNavigationItems(
    getFilteredAdminMenuItems(navigation, user), [], () => null,
  ).filter(item => checkHrefPermission(item.href, user))
  const allowed = { role: 'manager', permissions: [route] }
  const denied = { role: 'manager', permissions: ['/admin/quan-ly-qc'] }

  for (const tabs of menus) {
    const index = tabs.findIndex(item => item.href === route)
    assert.ok(index > 0)
    assert.equal(tabs[index - 1].href, '/admin/quan-ly-qc')
    assert.equal(tabs[index].label, 'Quản lý phiếu trải nghiệm')
    const navigation = [{ label: 'Quản lý Giáo viên & Vận hành', submenu: tabs }]
    assert.ok(searchFor(navigation, allowed).some(item => item.label === tabs[index].label && item.href === route))
    assert.ok(!searchFor(navigation, denied).some(item => item.label === tabs[index].label))
  }
  assert.equal(checkHrefPermission(`${route}/create`, allowed), true)
  assert.equal(checkHrefPermission(`${route}/create`, denied), false)
})
