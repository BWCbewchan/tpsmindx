import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attachmentDisplayName,
  checkedChoiceIds,
  courseStats,
  homeworkOpen,
  isValidAttachmentKey,
  lessonAverageScore,
  sanitizeHomeworkHtml,
  scratchProjectPath,
  submissionScore,
  type DeniseLessonItem,
  type QuizCheckResult,
} from '../lib/homework.ts';

test('Scratch projects accept only MindX document links to sb3 files', () => {
  const path = '/uploads/documents/project-1234.sb3';
  assert.equal(scratchProjectPath(path), path);
  assert.equal(scratchProjectPath(`https://resources.mindx.edu.vn${path}`), path);
  assert.equal(scratchProjectPath('https://example.com/uploads/documents/project.sb3'), null);
  assert.equal(scratchProjectPath('/uploads/documents/%2e%2e%2fsecret.sb3'), null);
  assert.equal(scratchProjectPath('/uploads/documents/project.zip'), null);
  assert.equal(scratchProjectPath('/uploads/documents/project.sb3?download=1'), null);
});

test('quiz feedback uses the chosen option when Denise says it is correct', () => {
  const options = ['Array', 'Object', 'String'].map((content, i) => ({
    answerId: i + 1, contentHtml: content, contentText: content, imageUrl: null,
  }));
  const result: QuizCheckResult = {
    isCorrect: true, hasExplain: false, explainHtml: '',
    correctAnswers: [{ answerId: 1, contentHtml: 'String', contentText: 'String' }],
  };
  assert.deepEqual(checkedChoiceIds(options, [3], result), [3]);
  assert.deepEqual(checkedChoiceIds(options, [2, 3], result), [2, 3]);
});

test('incorrect quiz feedback resolves the actual answer content before Denise response IDs', () => {
  const options = ['Array', 'Object', 'String'].map((content, i) => ({
    answerId: i + 1, contentHtml: content, contentText: content, imageUrl: null,
  }));
  const result: QuizCheckResult = {
    isCorrect: false, hasExplain: false, explainHtml: '',
    correctAnswers: [{ answerId: 1, contentHtml: '<p>Object</p>', contentText: 'Object' }],
  };
  assert.deepEqual(checkedChoiceIds(options, [3], result), [2]);
  assert.deepEqual(checkedChoiceIds(options, [3], {
    ...result, correctAnswers: [{ answerId: null, contentHtml: '', contentText: '' }],
  }), []);
});

test('sanitizeHomeworkHtml preserves safe Denise rich text and strips scripts/handlers', () => {
  const dirty =
    '<p><strong>Tài liệu: </strong><a href="https://drive.google.com/file/d/123/view" onclick="alert(1)">nhấp vào đây</a></p>' +
    '<script>alert("xss")</script>' +
    '<img src="https://resources.mindx.edu.vn/uploads/images/a.png" onerror="evil()" />' +
    '<a href="javascript:alert(1)">bad</a>';
  const clean = sanitizeHomeworkHtml(dirty);
  assert.ok(clean.includes('<strong>Tài liệu: </strong>'));
  assert.ok(clean.includes('href="https://drive.google.com/file/d/123/view"'));
  assert.ok(clean.includes('target="_blank"'));
  assert.ok(clean.includes('src="https://resources.mindx.edu.vn/uploads/images/a.png"'));
  assert.equal(clean.includes('<script'), false);
  assert.equal(clean.includes('onclick'), false);
  assert.equal(clean.includes('onerror'), false);
  assert.equal(clean.includes('javascript:'), false);
});

test('isValidAttachmentKey validates MindX S3 keys and rejects path traversal', () => {
  assert.equal(isValidAttachmentKey('uploads/1795689130048-index.html'), true);
  assert.equal(isValidAttachmentKey('https://resources.mindx.edu.vn/uploads/a.png'), true);
  assert.equal(isValidAttachmentKey('../etc/passwd'), false);
  assert.equal(isValidAttachmentKey('uploads/../secret.txt'), false);
  assert.equal(isValidAttachmentKey('https://evil.example/file.html'), false);
  assert.equal(isValidAttachmentKey(''), false);
});

test('attachmentDisplayName strips leading timestamp prefix cleanly', () => {
  assert.equal(attachmentDisplayName('uploads/1795689130048-index.html'), 'index.html');
  assert.equal(attachmentDisplayName('uploads/style.css'), 'style.css');
});

test('Denise score calculation and course stats match Denise formula', () => {
  const lessons: DeniseLessonItem[] = [
    {
      id: 'l1',
      lessonId: 'ls1',
      classId: 'c1',
      displayOrder: 1,
      sessionNumber: 1,
      status: 'COMPLETED',
      type: 'REVIEW_AND_PRACTICE',
      availableAt: '2026-11-19T13:00:00.000Z',
      open: true,
      name: 'Homework 1',
      learnTime: 0,
      checkpoint: null,
      submissions: [
        {
          id: 's1',
          type: 'QUIZ',
          score: 70,
          status: 'MARKED',
          category: 'QUIZ',
          lessonId: 'ls1',
          note: null,
          content: { totalQuiz: 10, submitQuiz: 10, correctAnswer: 7 },
        },
        {
          id: 's2',
          type: 'UPLOAD_FILE',
          score: null,
          status: 'SUBMITTED',
          category: 'PRACTICE_TASK1',
          lessonId: 'ls1',
          note: null,
          content: null,
        },
      ],
    },
    {
      id: 'l2',
      lessonId: 'ls2',
      classId: 'c1',
      displayOrder: 2,
      sessionNumber: 2,
      status: 'COMPLETED',
      type: 'REVIEW_AND_PRACTICE',
      availableAt: '2026-11-26T13:00:00.000Z',
      open: true,
      name: 'Homework 2',
      learnTime: 0,
      checkpoint: null,
      submissions: [
        {
          id: 's3',
          type: 'QUIZ',
          score: 30,
          status: 'MARKED',
          category: 'QUIZ',
          lessonId: 'ls2',
          note: null,
          content: { totalQuiz: 10, submitQuiz: 10, correctAnswer: 3 },
        },
      ],
    },
    {
      id: 'l3',
      lessonId: 'ls3',
      classId: 'c1',
      displayOrder: 3,
      sessionNumber: 3,
      status: 'NOT_STARTED',
      type: 'CHECKPOINT',
      availableAt: '2026-12-17T13:00:00.000Z',
      open: false,
      name: 'CP1',
      learnTime: 0,
      checkpoint: { isCheckpointOpen: false, startedAt: null, completedAt: null, expiredAt: null },
      submissions: [],
    },
  ];

  assert.equal(submissionScore(lessons[0].submissions[0]), 70);
  assert.equal(submissionScore(lessons[0].submissions[1]), null);
  assert.equal(lessonAverageScore(lessons[0]), 70);
  assert.deepEqual(courseStats(lessons), {
    averageScore: 50,
    completedLessons: 2,
    totalLessons: 3,
  });
});

test('homeworkOpen respects availableAt and checkpoint lock state', () => {
  const now = Date.parse('2026-12-17T10:00:00.000Z');
  assert.equal(homeworkOpen('2026-12-10T13:00:00.000Z', 'REVIEW_AND_PRACTICE', 'NOT_STARTED', null, now), true);
  assert.equal(homeworkOpen('2026-12-24T13:00:00.000Z', 'REVIEW_AND_PRACTICE', 'NOT_STARTED', null, now), false);
  assert.equal(
    homeworkOpen(
      '2026-12-10T13:00:00.000Z',
      'CHECKPOINT',
      'NOT_STARTED',
      { isCheckpointOpen: false, startedAt: null, completedAt: null, expiredAt: null },
      now,
    ),
    false,
  );
  assert.equal(
    homeworkOpen(
      '2026-12-10T13:00:00.000Z',
      'CHECKPOINT',
      'NOT_STARTED',
      { isCheckpointOpen: true, startedAt: null, completedAt: null, expiredAt: null },
      now,
    ),
    true,
  );
});
