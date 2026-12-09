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
const active = {Code:'SOURCE', 'Work email':email, 'User name':'mylogin', 'Full name':'Teacher', 'Status (update)':'Active'};
const existing = {code:'LEGACY', work_email:email, user_name:' MYLOGIN '};
for (const [name, source, teachers, expected, writes] of [
  ['different codes match by email and username', [active], [existing], true, 0],
  ['same code cannot override a username mismatch', [active], [{...existing, code:'SOURCE', user_name:'other'}], false, 0],
  ['another email owns username', [active], [{...existing, work_email:'other@example.test'}], false, 0],
  ['duplicate identity in TPS', [active], [existing, existing], false, 0],
  ['duplicate source email', [active, active], [existing], false, 0],
  ['duplicate source username', [active,{...active,'Work email':'other@example.test'}], [], false, 0],
  ['missing source username', [{...active,'User name':''}], [existing], false, 0],
  ['inactive', [{...active,'Status (update)':'Inactive'}], [], false, 0],
  ['deactive teacher with active check can access existing profile', [{...active,'Status (update)':'Deactive','Status check':'Active'}], [existing], true, 0],
  ['confirmed deactive teacher can link', [{...active,'Status (update)':'Deactive','Status check':'Deactive'}], [existing], true, 0],
  ['deactive status cannot override identity conflict', [{...active,'Status (update)':'Deactive'}], [{...existing,user_name:'another'}], false, 0],
  ['missing source email', [], [existing], false, 0],
  ['active new profile awaiting sheet lookup', [{...active,'Status check':'#N/A'}], [], true, 1],
  ['inactive override still blocks', [{...active,'Status check':'Inactive'}], [], false, 0],
  ['lookup error alone cannot confirm status', [{...active,'Status (update)':'','Status check':'#N/A'}], [], false, 0],
  ['new active teacher', [active], [], true, 1],
  ['occupied storage key', [active], [], false, 1],
]) test(name, async () => {
  let inserts = 0;
  const {linkTeacherProfile} = load('lib/link-teacher-profile.ts', {
    './db': {default: {query: async (sql,args) => {
      assert.deepEqual(Array.from(args), [email,'mylogin']);
      assert.doesNotMatch(sql, /\bcode\b/i);
      return {rows: teachers};
    }}},
    './teacher-sheet-snapshot': {readTeacherSheetSnapshot: async () => ''},
    './teacher-onboarding-source': {onboardingRows: () => source},
    './teacher-source-import': {insertMissingTeacherFromSource: async () => {
      inserts++; return {rows: name === 'occupied storage key' ? [] : [{}]};
    }},
  });
  const result = await linkTeacherProfile(email);
  assert.equal(result.dbUnavailable, false);
  assert.equal(result.exists, expected);
  assert.equal(result.awaitingProfile === true, name === 'missing source email');
  assert.equal(inserts, writes);
});
