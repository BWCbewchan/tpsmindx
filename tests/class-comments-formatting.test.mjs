import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import DOMPurify from 'isomorphic-dompurify';

const source = fs.readFileSync(new URL('../app/api/user/nhan-xet-lop-hoc/route.ts', import.meta.url), 'utf8');
const ast = ts.createSourceFile('route.ts', source, ts.ScriptTarget.Latest, true);
const helperNames = new Set([
  'escapeHtml',
  'richTextToPlain',
  'editorTextToHtml',
  'keepLessonFormatting',
  'normalizeLessonHtml',
  'lessonMatches',
]);
const helpers = ast.statements
  .filter((statement) => ts.isFunctionDeclaration(statement) && helperNames.has(statement.name?.text))
  .map((statement) => statement.getText(ast))
  .join('\n');
const allowedTags = ast.statements
  .filter((statement) => ts.isVariableStatement(statement) && statement.declarationList.declarations.some(
    (declaration) => declaration.name.getText(ast) === 'COMMENT_ALLOWED_TAGS',
  ))
  .map((statement) => statement.getText(ast))
  .join('\n');
const compiled = ts.transpileModule(
  `const DOMPurify = globalThis.__classCommentTestPurifier;\n${allowedTags}\n${helpers}\nexport { normalizeLessonHtml, lessonMatches };`,
  { compilerOptions: { module: ts.ModuleKind.ESNext } },
).outputText;
globalThis.__classCommentTestPurifier = DOMPurify;
const { normalizeLessonHtml, lessonMatches } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
);
delete globalThis.__classCommentTestPurifier;

test('lesson content keeps supported formatting and rejects unsafe HTML', () => {
  const result = normalizeLessonHtml(
    '<p style="text-align: center"><strong>Xin</strong> <em>chào</em> <span style="color: #aabbcc">lớp</span><span style="color: red; position: fixed">!</span><script>alert(1)</script></p>',
  );
  assert.match(result, /<strong>Xin<\/strong>/);
  assert.match(result, /<em>chào<\/em>/);
  assert.match(result, /style="color: #aabbcc"/);
  assert.match(result, /style="text-align: center"/);
  assert.doesNotMatch(result, /script|position: fixed|color: red/);
});

test('format-only edits are saved and homework can be empty', () => {
  const saved = { summary: '<p>Buổi học</p>', homework: '' };
  assert.equal(lessonMatches(saved, '<p>Buổi học</p>', ''), true);
  assert.equal(lessonMatches({ ...saved, summary: '<div>Buổi học</div>' }, '<p>Buổi học</p>', ''), true);
  assert.equal(lessonMatches(saved, '<p><strong>Buổi học</strong></p>', ''), false);
  assert.equal(normalizeLessonHtml(''), '');
});
