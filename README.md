# Teaching Portal System

A workspace for coordinating teacher training and classroom operations across campuses. Built with Next.js, React and TypeScript.

[Explore the project gallery](https://tran-chi-bao-portfolio.vercel.app/#du-an) · [Portal for authorized users](https://www.tpsmindx.com)

## What can people do with TPS?

| Role | Typical workflow |
| --- | --- |
| Instructor | Find assigned materials, complete an assessment and track training progress. |
| Training coordinator | Manage onboarding, share announcements and follow up on missing submissions. |
| Campus lead | Review class progress and teacher assignments within the campuses they manage. |

## Example workflow

A coordinator needs to know who still needs support before a new course starts. They check the assigned assessment against submitted work, identify missing submissions and follow up with the relevant instructors. A submission count can include repeat attempts, so it should be read separately from the number of teacher IDs.

## Explore the code

- [Application routes](./app) and [API handlers](./app/api)
- [Reusable UI components](./components) and [shared logic](./lib)
- [Tests](./tests), including attendance access and campus navigation
- [Database migrations](./migrations)

## Local development

Use Node.js 20.19.5 or newer and npm. Ask a maintainer for an approved development environment with sample records before running the app. The source checkout alone does not provide access to the hosted service.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Run `npm run lint` to check the code.

## Reporting a problem

Include the affected role, steps to reproduce with fictional records, expected behavior and actual behavior. Keep credentials, student information, staff records and internal screenshots out of public issues.
