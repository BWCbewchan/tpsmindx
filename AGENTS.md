<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Navigation search rule

Whenever a visible navigation tab is added, renamed, hidden, or permission-gated in either the teacher or management interface, its search result must follow the same navigation data and access rules. Include nested tabs and query-string destinations. Verify that an authorized user can find the tab by its displayed name and that an unauthorized user cannot find it. Do not maintain a separate manually synchronized list of searchable tabs.

## Vercel cron rule

Assume Vercel Hobby limits apply unless the plan for every deployment target has been verified. Before adding or changing a `crons` entry in `vercel.json`, check the [current Vercel Cron Jobs limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing). On Hobby, each cron job may run no more than once per day; hourly or minute-level schedules cause deployment to fail. For time-sensitive deadlines, enforce expiry in the relevant request handlers and use a daily cron only to process unattended records. Validate `vercel.json` and review every cron schedule before committing; a successful local `next build` does not verify plan-specific Vercel limits.
