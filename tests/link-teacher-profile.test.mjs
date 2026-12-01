import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(file, dependencies = {}) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {exports, console:{error(){}}, require:name => {
    assert.ok(name in dependencies, `Unexpected dependency ${name}`); return dependencies[name];
  }});
  return exports;
}
const email = 'teacher@example.test';
const active = {Code:'GV01','Work email':email,'Full name':'Giáo viên','Status (update)':'Active'};
for (const [name, rows, owners, expected, writes] of [
  ['active unique', [active], [], true, 1],
  ['duplicate work email', [active, active], [], false, 0],
  ['duplicate code', [active, {...active,'Work email':'other@example.test'}], [], false, 0],
  ['inactive', [{...active,'Status (update)':'Inactive'}], [], false, 0],
  ['missing', [], [], false, 0],
  ['code owned by another email', [active], [{work_email:'other@example.test'}], false, 0],
]) test(name, async () => {
  let inserted = 0;
  const {linkTeacherProfile} = load('lib/link-teacher-profile.ts', {
    './db':{default:{query:async sql=>({rows:sql.includes('WHERE lower(trim(code))')?owners:[]})}},
    './teacher-sheet-snapshot':{readTeacherSheetSnapshot:async()=>''},
    './teacher-onboarding-source':{onboardingRows:()=>rows},
    './teacher-source-import':{insertMissingTeacherFromSource:async()=>{inserted++;return {rows:[{}]}}},
  });
  const result = await linkTeacherProfile(email);
  assert.equal(result.dbUnavailable,false);
  assert.equal(result.exists,expected);
  assert.equal(inserted,writes);
});
