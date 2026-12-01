# Quiz

Quiz is a Firebase-backed examination platform with separate administrator and student portals. Administrators manage examinations, students, results, reporting, analytics, and platform defaults. Students can take scheduled, timed examinations, resume permitted attempts, and view their own results.

## Local development

Run these commands from the workspace root (the directory containing `.firebaserc`):

```sh
npm ci --prefix my-project
npm ci --prefix my-project/functions
npm run dev --prefix my-project
```

Configure Firebase Authentication (email/password), Cloud Firestore, and Cloud Functions for the Firebase project in `my-project/src/services/config.firebase.js`. The first administrator must verify their email and be included in both the frontend build variable `VITE_ADMIN_EMAILS` and the Cloud Functions `ADMIN_EMAILS` parameter. Set these in the build/deployment environment; a `.env` file is not required. Registration always creates a student account.

## Security and deployment

Callable Cloud Functions validate administrator/student roles and perform examination grading. Correct answer keys are stored separately from student-visible quiz data. Results are readable by students only through the server, which returns their own summaries; detailed answer reviews are served only when the examination's administrator-controlled review setting is enabled. Firestore rules deny client writes to quizzes, answer keys, attempts, results, reviews, announcements, and audit logs.

Build and deploy from the workspace root so Firebase uses the root configuration and hosting output:

```sh
npm run build
firebase deploy --only functions,firestore:rules,firestore:indexes,hosting
```

Expired attempts are graded by the `autoSubmitExpiredAttempts` scheduled Function, in addition to the in-session countdown. Firebase scheduled Functions require Cloud Scheduler to be enabled and may incur Google Cloud charges.

Grades use the following percentage bands: A (90–100), B (80–89), C (70–79), D (60–69), and F (below 60).

## Validation

```sh
npm run build
npm run lint --prefix my-project
npm run lint --prefix my-project/functions
```
