import {
  rejectIfTrainingLookupForbidden,
  requireBearerSession,
} from '@/lib/datasource-api-auth';
import { withApiProtection } from '@/lib/api-protection';
import pool from '@/lib/db';
import { normalizeStorageUrl } from '@/lib/storage-url';
import {
  effectiveVideoCompletionFromRaw,
  hasTmsWatchEvidenceForVideoIds,
  lessonDurationSecondsFromSegments,
  mergedWatchSecondsForVideoIds,
} from '@/lib/training-effective-video-completion';
import { pendingTrainingCode, resolveTrainingTeacherCode, trainingStatsByEmail } from '@/lib/training-teacher-code';
import { NextRequest, NextResponse } from 'next/server';

export const GET = withApiProtection(async (request: NextRequest) => {
  try {
    const auth = await requireBearerSession(request);
    if (!auth.ok) return auth.response;

    const searchParams = request.nextUrl.searchParams;
    const self = searchParams.get('self')
    if (self !== null && (!self || self !== auth.sessionEmail.trim().toLowerCase())) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    const stats = self ? await trainingStatsByEmail(pool, self) : undefined
    const ownCode = String(stats?.teacher_code ?? (self ? pendingTrainingCode(self) : '')).trim().toLowerCase()
    const teacherCode = self ? ownCode : (searchParams.get('code') || '').toLowerCase().trim();

    console.log('[Training DB API] Fetching data for teacher code:', teacherCode);

    if (!self && !teacherCode) {
      return NextResponse.json({ error: 'Teacher code is required' }, { status: 400 });
    }

    const denied = self ? null : await rejectIfTrainingLookupForbidden(
      auth.sessionEmail,
      auth.privileged,
      '',
      teacherCode,
    );
    if (denied) return denied;

    const { canonicalCode, aliases: allTeacherCodes } =
      self ? { canonicalCode: ownCode, aliases: ownCode ? [ownCode] : [] } : await resolveTrainingTeacherCode(pool, teacherCode, auth.sessionEmail);

    // Fetch teacher stats - auto-create if not exists, but always enrich from teachers table when possible.
    const teacherInfoQuery = `
      SELECT
        COALESCE(NULLIF(full_name, ''), $1) AS full_name,
        COALESCE(NULLIF(user_name, ''), NULL) AS username,
        COALESCE(NULLIF(work_email, ''), '') AS work_email,
        COALESCE(NULLIF(main_centre, ''), NULL) AS center,
        COALESCE(NULLIF(course_line, ''), NULL) AS teaching_block
      FROM teachers
      WHERE LOWER(TRIM(code)) = $1
      LIMIT 1
    `;
    const teacherInfoResult = self ? { rows: [] } : await pool.query(teacherInfoQuery, [canonicalCode]);
    const teacherInfo = teacherInfoResult.rows[0] || null;

    const teacherQuery = `
      INSERT INTO training_teacher_stats 
      (teacher_code, full_name, username, work_email, center, teaching_block, status, total_score)
      VALUES ($1, $2, $3, $4, $5, $6, 'Active', 0.00)
      ON CONFLICT (teacher_code) DO UPDATE 
      SET
        full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), training_teacher_stats.full_name),
        username = COALESCE(NULLIF(EXCLUDED.username, ''), training_teacher_stats.username),
        work_email = COALESCE(NULLIF(EXCLUDED.work_email, ''), training_teacher_stats.work_email),
        center = COALESCE(NULLIF(EXCLUDED.center, ''), training_teacher_stats.center),
        teaching_block = COALESCE(NULLIF(EXCLUDED.teaching_block, ''), training_teacher_stats.teaching_block),
        updated_at = CURRENT_TIMESTAMP
      RETURNING *
    `;
    const teacherResult = self ? { rows: [stats ?? {}] } : await pool.query(teacherQuery, [
      canonicalCode,
      teacherInfo?.full_name || canonicalCode,
      teacherInfo?.username || null,
      teacherInfo?.work_email || (canonicalCode.startsWith('@tps:') ? auth.sessionEmail : ''),
      teacherInfo?.center || null,
      teacherInfo?.teaching_block || null,
    ]);
    const teacherStats = teacherResult.rows[0];

    console.log('[Training DB API] Teacher stats loaded:', teacherCode);

    // Fetch all active videos (lessons) ordered by lesson_number
    const videosQuery = `
      SELECT 
        id,
        title,
        video_link,
        video_group_id,
        chunk_index,
        chunk_total,
        thumbnail_url,
        description,
        duration_minutes,
        duration_seconds,
        lesson_number,
        status
      FROM training_videos
      WHERE status = 'active'
        AND COALESCE(video_category, 'advanced') <> 'onboarding'
      ORDER BY lesson_number ASC
    `;
    const quizEvidenceByVideoQuery = `
      SELECT DISTINCT tva.video_id
      FROM training_assignment_submissions tas
      INNER JOIN training_video_assignments tva ON tva.id = tas.assignment_id
      WHERE LOWER(TRIM(tas.teacher_code)) = ANY($1::text[])
        AND tva.video_id IS NOT NULL
        AND (
          tas.status = 'graded'
          OR (tas.submitted_at IS NOT NULL AND tas.status IN ('submitted', 'graded'))
        )
    `;

    const [videosResult, scoresResult, quizEvidenceResult, attemptsResult] = await Promise.all([
      pool.query(videosQuery),
      pool.query(
        `
      SELECT 
        video_id,
        score,
        completion_status,
        completed_at,
        time_spent_seconds,
        COALESCE(server_time_seconds, 0) AS server_time_seconds,
        last_heartbeat_at
      FROM training_teacher_video_scores
      WHERE LOWER(TRIM(teacher_code)) = ANY($1::text[])
      ORDER BY
        video_id ASC,
        COALESCE(score, 0) ASC,
        CASE completion_status
          WHEN 'completed' THEN 3
          WHEN 'watched' THEN 2
          WHEN 'in_progress' THEN 1
          ELSE 0
        END ASC,
        COALESCE(server_time_seconds, 0) ASC,
        updated_at ASC
    `,
        [allTeacherCodes],
      ),
      pool.query(quizEvidenceByVideoQuery, [allTeacherCodes]),
      pool.query(`
        SELECT
          tva.video_id,
          tas.score,
          tas.status
        FROM training_assignment_submissions tas
        JOIN training_video_assignments tva ON tva.id = tas.assignment_id
        WHERE LOWER(TRIM(tas.teacher_code)) = ANY($1::text[])
          AND tas.status IN ('submitted', 'graded')
          AND tas.score IS NOT NULL
      `, [allTeacherCodes]),
    ]);

    const quizEvidenceVideoIds = new Set<number>(
      quizEvidenceResult.rows.map((r: { video_id: number }) => r.video_id),
    );

    // Auto-update duration for videos with placeholder (30 mins) or missing duration
    const durationUpdates = videosResult.rows
      .filter(video => (!video.duration_minutes || video.duration_minutes === 30) && video.video_link)
      .map(async (video) => {
        // Duration calculate logic has been removed to avoid memory crashes on Vercel
        console.log(`[Training DB API] Keeping default 30 duration for video ${video.id}...`);
      });

    // Process updates in parallel (await to ensure response has correct data)
    if (durationUpdates.length > 0) {
      await Promise.all(durationUpdates);
    }

    // Create a map of video_id to score
    const scoresMap = new Map<
      number,
      {
        score: number
        completion_status: string
        completed_at: unknown
        time_spent_seconds: number
        server_time_seconds: number
        last_heartbeat_at: string | Date | null
      }
    >();
    scoresResult.rows.forEach((row: {
      video_id: number
      score: unknown
      completion_status: string
      completed_at: unknown
      time_spent_seconds: number | null
      server_time_seconds: number | null
      last_heartbeat_at: string | Date | null
    }) => {
      scoresMap.set(row.video_id, {
        score: parseFloat(String(row.score)) || 0,
        completion_status: row.completion_status,
        completed_at: row.completed_at,
        time_spent_seconds: row.time_spent_seconds || 0,
        server_time_seconds: Number(row.server_time_seconds) || 0,
        last_heartbeat_at: row.last_heartbeat_at ?? null,
      });
    });

    // Map video_id -> best quiz score
    const quizScoresMap = new Map<number, number>();
    attemptsResult.rows.forEach((row: { video_id: number; score: number }) => {
      const currentBest = quizScoresMap.get(row.video_id) || -Infinity;
      if (row.score > currentBest) {
        quizScoresMap.set(row.video_id, row.score);
      }
    });

    // Group split videos into one representative lesson per group.
    const groupedVideoMap = new Map<string, any[]>();
    videosResult.rows.forEach((video) => {
      const groupKey = video.video_group_id ? `group:${video.video_group_id}` : `single:${video.id}`;
      if (!groupedVideoMap.has(groupKey)) groupedVideoMap.set(groupKey, []);
      groupedVideoMap.get(groupKey)!.push(video);
    });

    const groupedVideos = Array.from(groupedVideoMap.values()).map((videosInGroup) => {
      const sorted = [...videosInGroup].sort((a, b) => {
        const left = a.chunk_index ?? 0;
        const right = b.chunk_index ?? 0;
        if (left !== right) return left - right;
        return a.id - b.id;
      });

      const representative = sorted[0];
      const totalDuration = sorted.reduce((sum, item) => sum + (Number(item.duration_minutes) || 0), 0);
      const normalizedTitle = representative.title
        ? representative.title.replace(/\s*[-–—]?\s*(\[?P\d+(\/\d+)?\]?|part-\d+)\s*$/i, '').replace(/\s*\(Phần \d+\)$/i, '').trim()
        : representative.title;

      // Extract segments out to a dedicated array instead of Cloudinary concatenation.
      const segments = sorted.map((vid) => ({
        id: vid.id,
        url: normalizeStorageUrl(vid.video_link),
        // We pass chunk duration for the specialized player later (fallback if duration is faulty)
        duration_minutes: Number(vid.duration_minutes) || 0,
        duration_seconds: vid.duration_seconds != null ? Number(vid.duration_seconds) : null
      }));

      return {
        ...representative,
        title: normalizedTitle || representative.title,
        duration_minutes: totalDuration > 0 ? totalDuration : representative.duration_minutes,
        video_link: representative.video_link, // Representative cover
        segments: segments, // Push array of links to frontend
        source_video_ids: sorted.map((item) => item.id),
      };
    });

    // Build lessons with score merged from all source parts in each group.
    const lessons = groupedVideos.map((video, index) => {
      const sourceIds: number[] = Array.isArray(video.source_video_ids) ? video.source_video_ids : [video.id];
      const scoreCandidates = sourceIds
        .map((id) => scoresMap.get(id))
        .filter(Boolean);

      const scoreData = scoreCandidates.length > 0
        ? scoreCandidates.reduce((best: any, current: any) => {
          const statusPriority = (status: string | null | undefined) => {
            if (status === 'completed') return 3;
            if (status === 'watched') return 2;
            if (status === 'in_progress') return 1;
            return 0;
          };

          const bestPriority = statusPriority(best?.completion_status);
          const currentPriority = statusPriority(current?.completion_status);
          if (currentPriority > bestPriority) return current;
          if (currentPriority < bestPriority) return best;

          const bestTime = Number(best?.time_spent_seconds || 0);
          const currentTime = Number(current?.time_spent_seconds || 0);
          if (currentTime > bestTime) return current;

          return best;
        }, scoreCandidates[0])
        : null;

      const durationSeconds = lessonDurationSecondsFromSegments(
        video.segments,
        video.duration_minutes,
      );
      const mergedWatchedSeconds = mergedWatchSecondsForVideoIds(sourceIds, scoresMap);
      const cappedWatchedSeconds =
        durationSeconds > 0
          ? Math.min(mergedWatchedSeconds, Math.ceil(durationSeconds * 1.05))
          : mergedWatchedSeconds;

      const hasQuizEvidenceForLesson = sourceIds.some((id) =>
        quizEvidenceVideoIds.has(id),
      );

      const hasTmsWatchHeartbeat = hasTmsWatchEvidenceForVideoIds(
        sourceIds,
        scoresMap,
      );

      const effective = effectiveVideoCompletionFromRaw({
        rawCompletionStatus: scoreData ? scoreData.completion_status : 'not_started',
        rawCompletedAt: scoreData ? (scoreData.completed_at as string | Date | null) : null,
        mergedWatchedSeconds,
        durationSeconds,
        hasPlatformQuizEvidenceForVideo: hasQuizEvidenceForLesson,
        hasTmsWatchHeartbeat,
      });

      const importedScore = scoreData ? scoreData.score : 0;
      const quizScore = sourceIds.reduce(
        (best, sourceId) => Math.max(best, quizScoresMap.get(sourceId) ?? -Infinity),
        -Infinity,
      );
      const finalScore = Math.max(importedScore, quizScore);
      const completionStatus =
        finalScore > 0 &&
        finalScore < 7 &&
        effective.completion_status === 'completed'
          ? 'watched'
          : finalScore >= 7
            ? 'completed'
            : effective.completion_status;
      const displayWatchedSeconds =
        durationSeconds > 0 &&
        ['watched', 'completed'].includes(completionStatus)
          ? durationSeconds
          : cappedWatchedSeconds;

      return {
        id: video.id,
        name: video.title || `Video ${video.id}`,
        score: finalScore === -Infinity ? 0 : finalScore,
        link: normalizeStorageUrl(video.video_link),
        segments: video.segments, // Included chunks
        thumbnail_url: normalizeStorageUrl(video.thumbnail_url) || null,
        description: video.description,
        duration_minutes: video.duration_minutes,
        lesson_number: video.lesson_number || (index + 1),
        completion_status: completionStatus,
        completed_at:
          completionStatus === 'completed' ? effective.completed_at : null,
        time_spent_seconds: displayWatchedSeconds,
      };
    });

    // Calculate averageScore from the merged lessons data
    // Điểm trung bình bằng tổng điểm số chia cho tổng số lượng bài tập (lessons) bao gồm cả bài chưa làm
    const averageScore = lessons.length > 0
      ? lessons.reduce((sum, l) => sum + (l.score || 0), 0) / lessons.length
      : 0;

    const trainingData = {
      no: teacherStats.id,
      fullName: teacherStats.full_name,
      code: teacherStats.teacher_code,
      userName: teacherStats.username,
      workEmail: teacherStats.work_email,
      phoneNumber: teacherStats.phone_number,
      status: teacherStats.status,
      centers: teacherStats.center,
      khoiFinal: teacherStats.teaching_block,
      position: teacherStats.position,
      averageScore: parseFloat(averageScore.toFixed(2)),
      totalScore: parseFloat(teacherStats.total_score) || 0,
      lessons: lessons
    };

    console.log('[Training DB API] Successfully fetched data for:', teacherCode);
    console.log('[Training DB API] Total lessons:', lessons.length);
    console.log(
      '[Training DB API] Effective completed lessons:',
      lessons.filter((l) => l.completion_status === 'completed').length,
    );
    console.log('[Training DB API] Average score:', averageScore.toFixed(2));

    return NextResponse.json(trainingData);
  } catch (error) {
    console.error('[Training DB API] Error:', error);
    console.error('[Training DB API] Error details:', error instanceof Error ? error.message : 'Unknown error');

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Unknown error',
        details: 'Failed to fetch training data from database'
      },
      { status: 500 }
    );
  }
});
