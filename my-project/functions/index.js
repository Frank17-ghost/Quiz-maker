const crypto = require("node:crypto");
const admin = require("firebase-admin");
const { defineString } = require("firebase-functions/params");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");

admin.initializeApp();

const db = admin.firestore();
const Timestamp = admin.firestore.Timestamp;
const FieldValue = admin.firestore.FieldValue;
const adminEmails = defineString("ADMIN_EMAILS", {
  default: "admin@quizmaker.com",
});

function requireUser(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in to continue.");
  }
  return request.auth;
}

async function requireAdmin(request) {
  const auth = requireUser(request);
  const profile = await db.collection("users").doc(auth.uid).get();
  if (!profile.exists || profile.data().role !== "admin") {
    throw new HttpsError("permission-denied", "Administrator access is required.");
  }
  return auth;
}

async function requireStudent(request) {
  const auth = requireUser(request);
  const profile = await db.collection("users").doc(auth.uid).get();
  if (!profile.exists || profile.data().role !== "student" || profile.data().disabled) {
    throw new HttpsError("permission-denied", "A student account is required.");
  }
  return auth;
}

function timestampMillis(value) {
  if (!value) return null;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function attemptIdFor(studentId, quizId) {
  return crypto
    .createHash("sha256")
    .update(`${studentId}:${quizId}`)
    .digest("hex");
}

function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = crypto.randomInt(index + 1);
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function publicQuestion(question, optionOrder) {
  const safeQuestion = { ...question };
  delete safeQuestion.correctIndex;
  return {
    ...safeQuestion,
    options: optionOrder.map((index) => question.options[index]),
  };
}

function isPresentedAnswerCorrect(questionId, optionIndex, attempt, questions) {
  const question = questions.find((item) => item.id === questionId);
  const optionOrder = attempt.optionOrders?.[questionId];
  return Boolean(
    question &&
      Number.isInteger(question.correctIndex) &&
      Number.isInteger(optionOrder?.[optionIndex]) &&
      optionOrder[optionIndex] === question.correctIndex
  );
}

async function loadQuestions(quizId) {
  const quizRef = db.collection("quizzes").doc(quizId);
  const questionSnapshot = await quizRef
    .collection("questions")
    .orderBy("position", "asc")
    .get();

  if (!questionSnapshot.empty) {
    return Promise.all(
      questionSnapshot.docs.map(async (questionDoc) => {
        const question = { id: questionDoc.id, ...questionDoc.data() };
        const keyDoc = await db
          .collection("quizAnswerKeys")
          .doc(quizId)
          .collection("answers")
          .doc(questionDoc.id)
          .get();
        return {
          ...question,
          correctIndex: keyDoc.exists ? keyDoc.data().correctIndex : null,
        };
      })
    );
  }

  const quizDoc = await quizRef.get();
  if (!quizDoc.exists) return [];
  return (quizDoc.data().questions || []).map((question, index) => ({
    id: question.id || `legacy-${index}`,
    text: question.text,
    options: question.options || [],
    marks: Number(question.marks) || 1,
    correctIndex: Number.isInteger(question.correctIndex)
      ? question.correctIndex
      : null,
    position: index,
  }));
}

async function getQuizForAdmin(quizDoc) {
  const quiz = { id: quizDoc.id, ...quizDoc.data() };
  const questions = await loadQuestions(quizDoc.id);
  return {
    ...quiz,
    questions: questions.map((question) => ({
      ...question,
      marks: Number(question.marks) || 1,
    })),
    scheduledStart: timestampMillis(quiz.scheduledStart),
    scheduledEnd: timestampMillis(quiz.scheduledEnd),
  };
}

function quizSummary(quizDoc) {
  const quiz = quizDoc.data();
  return {
    id: quizDoc.id,
    title: quiz.title || "Untitled examination",
    description: quiz.description || "",
    subject: quiz.subject || "",
    durationMinutes: Number(quiz.durationMinutes) || 30,
    passMark: Number.isFinite(Number(quiz.passMark)) ? Number(quiz.passMark) : 50,
    questionCount: Number(quiz.questionCount) || quiz.questions?.length || 0,
    totalMarks: Number(quiz.totalMarks) || 0,
    scheduledStart: timestampMillis(quiz.scheduledStart),
    scheduledEnd: timestampMillis(quiz.scheduledEnd),
    published: Boolean(quiz.published),
    allowResume: quiz.allowResume !== false,
    allowReview: quiz.allowReview === true,
    shuffleQuestions: Boolean(quiz.shuffleQuestions),
    shuffleOptions: Boolean(quiz.shuffleOptions),
  };
}

function gradeForPercentage(percentage) {
  if (percentage >= 90) return "A";
  if (percentage >= 80) return "B";
  if (percentage >= 70) return "C";
  if (percentage >= 60) return "D";
  return "F";
}

function studentResult(result, canReview = false) {
  const summary = { ...result };
  delete summary.answers;
  delete summary.questionBreakdown;
  return {
    ...summary,
    grade: summary.grade || gradeForPercentage(Number(summary.percentage) || 0),
    canReview,
  };
}

async function recordActivity(actorId, action, details = {}) {
  await db.collection("auditLogs").add({
    actorId,
    action,
    details,
    createdAt: FieldValue.serverTimestamp(),
  });
}

function parseQuizInput(data) {
  if (!data || typeof data !== "object") {
    throw new HttpsError("invalid-argument", "Quiz details are required.");
  }
  const title = String(data.title || "").trim();
  const subject = String(data.subject || "").trim();
  const durationMinutes = Number(data.durationMinutes);
  const passMark = Number(data.passMark);
  const questions = data.questions;

  if (!title || !subject) {
    throw new HttpsError("invalid-argument", "Enter a quiz title and subject.");
  }
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new HttpsError("invalid-argument", "Add at least one question.");
  }
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1) {
    throw new HttpsError("invalid-argument", "Duration must be a positive number of minutes.");
  }
  if (!Number.isFinite(passMark) || passMark < 0 || passMark > 100) {
    throw new HttpsError("invalid-argument", "Pass mark must be between 0 and 100 percent.");
  }

  const normalizedQuestions = questions.map((question, index) => {
    const text = String(question.text || "").trim();
    const options = Array.isArray(question.options)
      ? question.options.map((option) => String(option || "").trim())
      : [];
    const correctIndex = Number(question.correctIndex);
    const marks = Number(question.marks);

    if (
      !text ||
      options.length !== 4 ||
      options.some((option) => !option) ||
      !Number.isInteger(correctIndex) ||
      correctIndex < 0 ||
      correctIndex >= options.length ||
      !Number.isFinite(marks) ||
      marks <= 0
    ) {
      throw new HttpsError(
        "invalid-argument",
        `Complete question ${index + 1}, choose its correct answer, and assign positive marks.`
      );
    }

    return {
      id: typeof question.id === "string" && question.id
        ? question.id
        : crypto.randomUUID(),
      text,
      options,
      correctIndex,
      marks,
      position: index,
    };
  });
  const scheduledStart = timestampMillis(data.scheduledStart);
  const scheduledEnd = timestampMillis(data.scheduledEnd);
  if (scheduledStart && scheduledEnd && scheduledEnd <= scheduledStart) {
    throw new HttpsError("invalid-argument", "The end time must be after the start time.");
  }

  return {
    title,
    description: String(data.description || "").trim(),
    subject,
    durationMinutes,
    passMark,
    scheduledStart: scheduledStart ? Timestamp.fromMillis(scheduledStart) : null,
    scheduledEnd: scheduledEnd ? Timestamp.fromMillis(scheduledEnd) : null,
    allowResume: data.allowResume !== false,
    allowReview: data.allowReview === true,
    shuffleQuestions: Boolean(data.shuffleQuestions),
    shuffleOptions: Boolean(data.shuffleOptions),
    published: Boolean(data.published),
    questions: normalizedQuestions,
  };
}

async function deleteQuestionCollections(quizId) {
  const quizRef = db.collection("quizzes").doc(quizId);
  const [questions, keys] = await Promise.all([
    quizRef.collection("questions").get(),
    db.collection("quizAnswerKeys").doc(quizId).collection("answers").get(),
  ]);
  const refs = [
    ...questions.docs.map((document) => document.ref),
    ...keys.docs.map((document) => document.ref),
  ];
  for (let offset = 0; offset < refs.length; offset += 400) {
    const batch = db.batch();
    refs.slice(offset, offset + 400).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
}

exports.bootstrapAdmin = onCall(async (request) => {
  const auth = requireUser(request);
  const email = String(auth.token.email || "").toLowerCase();
  const allowedEmails = adminEmails
    .value()
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  if (!auth.token.email_verified || !allowedEmails.includes(email)) {
    throw new HttpsError(
      "permission-denied",
      "This verified email is not configured as an administrator."
    );
  }

  await db.collection("users").doc(auth.uid).set(
    {
      name: auth.token.name || "",
      email,
      role: "admin",
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  await recordActivity(auth.uid, "administrator_bootstrapped", { email });
  return { role: "admin" };
});

exports.getAdminDashboardData = onCall(async (request) => {
  await requireAdmin(request);
  const [
    quizSnapshot,
    resultSnapshot,
    userSnapshot,
    activitySnapshot,
    settingsDoc,
    quizCountSnapshot,
    publishedQuizCountSnapshot,
    studentCountSnapshot,
    resultCountSnapshot,
    passedResultCountSnapshot,
    failedResultCountSnapshot,
    inProgressCountSnapshot,
  ] =
    await Promise.all([
      db.collection("quizzes").orderBy("createdAt", "desc").limit(500).get(),
      db.collection("results").orderBy("completedAt", "desc").limit(2000).get(),
      db.collection("users").orderBy("name").limit(2000).get(),
      db.collection("auditLogs").orderBy("createdAt", "desc").limit(100).get(),
      db.collection("platformSettings").doc("examinations").get(),
      db.collection("quizzes").count().get(),
      db.collection("quizzes").where("published", "==", true).count().get(),
      db.collection("users").where("role", "==", "student").count().get(),
      db.collection("results").count().get(),
      db.collection("results").where("passed", "==", true).count().get(),
      db.collection("results").where("passed", "==", false).count().get(),
      db.collection("attempts").where("status", "==", "in_progress").count().get(),
    ]);

  const quizzes = await Promise.all(quizSnapshot.docs.map(getQuizForAdmin));
  const reviewDocs = [];
  for (let offset = 0; offset < resultSnapshot.docs.length; offset += 400) {
    const refs = resultSnapshot.docs
      .slice(offset, offset + 400)
      .map((resultDoc) => db.collection("resultReviews").doc(resultDoc.id));
    if (refs.length) reviewDocs.push(...(await db.getAll(...refs)));
  }
  const reviewsById = new Map(
    reviewDocs
      .filter((reviewDoc) => reviewDoc.exists)
      .map((reviewDoc) => [reviewDoc.id, reviewDoc.data()])
  );
  return {
    quizzes,
    stats: {
      quizCount: quizCountSnapshot.data().count,
      publishedQuizCount: publishedQuizCountSnapshot.data().count,
      studentCount: studentCountSnapshot.data().count,
      resultCount: resultCountSnapshot.data().count,
      passedResultCount: passedResultCountSnapshot.data().count,
      failedResultCount: failedResultCountSnapshot.data().count,
    },
    inProgressCount: inProgressCountSnapshot.data().count,
    settings: {
      defaultDurationMinutes: settingsDoc.exists && Number.isInteger(settingsDoc.data().defaultDurationMinutes)
        ? settingsDoc.data().defaultDurationMinutes
        : 30,
      defaultPassMark: settingsDoc.exists && Number.isFinite(Number(settingsDoc.data().defaultPassMark))
        ? Number(settingsDoc.data().defaultPassMark)
        : 50,
      defaultAllowReview: settingsDoc.exists && settingsDoc.data().defaultAllowReview === true,
    },
    results: resultSnapshot.docs.map((resultDoc) => {
      const review = reviewsById.get(resultDoc.id);
      return {
        id: resultDoc.id,
        ...resultDoc.data(),
        grade: resultDoc.data().grade ||
          gradeForPercentage(Number(resultDoc.data().percentage) || 0),
        ...(review ? { questionBreakdown: review.questionBreakdown || [] } : {}),
        completedAt: timestampMillis(resultDoc.data().completedAt),
      };
    }),
    students: userSnapshot.docs
      .filter((userDoc) => userDoc.data().role === "student")
      .map((userDoc) => ({
        id: userDoc.id,
        ...userDoc.data(),
        createdAt: timestampMillis(userDoc.data().createdAt),
      })),
    activity: activitySnapshot.docs.map((logDoc) => ({
      id: logDoc.id,
      ...logDoc.data(),
      createdAt: timestampMillis(logDoc.data().createdAt),
    })),
  };
});

exports.saveAdminSettings = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const durationMinutes = Number(request.data?.defaultDurationMinutes);
  const passMark = Number(request.data?.defaultPassMark);
  const allowReview = request.data?.defaultAllowReview;

  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 1 ||
    durationMinutes > 1440 ||
    !Number.isFinite(passMark) ||
    passMark < 0 ||
    passMark > 100 ||
    typeof allowReview !== "boolean"
  ) {
    throw new HttpsError("invalid-argument", "Enter valid examination defaults.");
  }

  const settings = {
    defaultDurationMinutes: durationMinutes,
    defaultPassMark: passMark,
    defaultAllowReview: allowReview,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: auth.uid,
  };
  await db.collection("platformSettings").doc("examinations").set(settings);
  await recordActivity(auth.uid, "platform_settings_updated", {
    defaultDurationMinutes: durationMinutes,
    defaultPassMark: passMark,
    defaultAllowReview: allowReview,
  });
  return {
    defaultDurationMinutes: durationMinutes,
    defaultPassMark: passMark,
    defaultAllowReview: allowReview,
  };
});

exports.getStudentDashboardData = onCall(async (request) => {
  const auth = await requireStudent(request);
  const [profileDoc, quizSnapshot, resultSnapshot, attemptSnapshot, noticeSnapshot] =
    await Promise.all([
      db.collection("users").doc(auth.uid).get(),
      db.collection("quizzes").where("published", "==", true).limit(1000).get(),
      db
        .collection("results")
        .where("studentId", "==", auth.uid)
        .limit(500)
        .get(),
      db
        .collection("attempts")
        .where("studentId", "==", auth.uid)
        .where("status", "==", "in_progress")
        .limit(100)
        .get(),
      db.collection("announcements").orderBy("createdAt", "desc").limit(30).get(),
    ]);

  const quizzes = quizSnapshot.docs.map(quizSummary);
  const quizzesById = new Map(quizzes.map((quiz) => [quiz.id, quiz]));
  const missingQuizIds = [...new Set(
    resultSnapshot.docs
      .map((resultDoc) => resultDoc.data().quizId)
      .filter((quizId) => !quizzesById.has(quizId))
  )];
  const resultQuizDocs = [];
  for (let offset = 0; offset < missingQuizIds.length; offset += 400) {
    const refs = missingQuizIds
      .slice(offset, offset + 400)
      .map((quizId) => db.collection("quizzes").doc(quizId));
    if (refs.length) resultQuizDocs.push(...(await db.getAll(...refs)));
  }
  resultQuizDocs.forEach((quizDoc) => {
    if (quizDoc.exists) quizzesById.set(quizDoc.id, quizSummary(quizDoc));
  });

  return {
    profile: {
      name: profileDoc.data().name || "",
      email: profileDoc.data().email || auth.token.email || "",
      createdAt: timestampMillis(profileDoc.data().createdAt),
    },
    quizzes,
    results: resultSnapshot.docs
      .map((resultDoc) => {
        const result = resultDoc.data();
        return {
          ...studentResult(
            result,
            quizzesById.get(result.quizId)?.allowReview === true
          ),
          id: resultDoc.id,
          completedAt: timestampMillis(result.completedAt),
        };
      })
      .sort((first, second) => (second.completedAt || 0) - (first.completedAt || 0)),
    attempts: attemptSnapshot.docs.map((attemptDoc) => ({
    id: attemptDoc.id,
    quizId: attemptDoc.data().quizId,
    quizTitle: attemptDoc.data().quizTitle,
    expiresAt: timestampMillis(attemptDoc.data().expiresAt),
    answeredCount: Object.keys(attemptDoc.data().answers || {}).length,
    questionCount: attemptDoc.data().questionOrder.length,
    allowResume: attemptDoc.data().allowResume !== false,
    })),
    announcements: noticeSnapshot.docs.map((noticeDoc) => ({
      id: noticeDoc.id,
      ...noticeDoc.data(),
      createdAt: timestampMillis(noticeDoc.data().createdAt),
    })),
  };
});

exports.getExamReview = onCall(async (request) => {
  const auth = await requireStudent(request);
  const resultId = String(request.data?.resultId || "");
  if (!resultId) {
    throw new HttpsError("invalid-argument", "An examination result is required.");
  }

  const resultDoc = await db.collection("results").doc(resultId).get();
  if (!resultDoc.exists || resultDoc.data().studentId !== auth.uid) {
    throw new HttpsError("not-found", "Examination result not found.");
  }
  const quizDoc = await db.collection("quizzes").doc(resultDoc.data().quizId).get();
  if (!quizDoc.exists || quizDoc.data().allowReview !== true) {
    throw new HttpsError(
      "permission-denied",
      "Answer review has not been enabled for this examination."
    );
  }

  const reviewDoc = await db.collection("resultReviews").doc(resultId).get();
  return {
    ...studentResult(resultDoc.data(), true),
    id: resultDoc.id,
    questionBreakdown: reviewDoc.exists
      ? reviewDoc.data().questionBreakdown || []
      : resultDoc.data().questionBreakdown || [],
  };
});

exports.saveQuiz = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const quiz = parseQuizInput(request.data);
  const quizId = typeof request.data.quizId === "string" && request.data.quizId
    ? request.data.quizId
    : db.collection("quizzes").doc().id;
  if (quizId.includes("/")) {
    throw new HttpsError("invalid-argument", "Invalid quiz identifier.");
  }

  const quizRef = db.collection("quizzes").doc(quizId);
  const existing = await quizRef.get();
  if (existing.exists) {
    const activeAttempts = await db
      .collection("attempts")
      .where("quizId", "==", quizId)
      .where("status", "==", "in_progress")
      .limit(1)
      .get();
    if (!activeAttempts.empty) {
      throw new HttpsError(
        "failed-precondition",
        "This examination cannot be edited while a student is taking it."
      );
    }
    await quizRef.update({ published: false });
  }

  await deleteQuestionCollections(quizId);
  for (let offset = 0; offset < quiz.questions.length; offset += 200) {
    const batch = db.batch();
    quiz.questions.slice(offset, offset + 200).forEach((question) => {
      const questionRef = quizRef.collection("questions").doc(question.id);
      const keyRef = db
        .collection("quizAnswerKeys")
        .doc(quizId)
        .collection("answers")
        .doc(question.id);
      const { correctIndex, ...publicQuestionData } = question;
      batch.set(questionRef, publicQuestionData);
      batch.set(keyRef, { correctIndex });
    });
    await batch.commit();
  }

  const totalMarks = quiz.questions.reduce((total, question) => total + question.marks, 0);
  const quizData = {
    title: quiz.title,
    description: quiz.description,
    subject: quiz.subject,
    durationMinutes: quiz.durationMinutes,
    passMark: quiz.passMark,
    questionCount: quiz.questions.length,
    totalMarks,
    scheduledStart: quiz.scheduledStart,
    scheduledEnd: quiz.scheduledEnd,
    allowResume: quiz.allowResume,
    allowReview: quiz.allowReview,
    shuffleQuestions: quiz.shuffleQuestions,
    shuffleOptions: quiz.shuffleOptions,
    published: quiz.published,
    createdBy: existing.exists ? existing.data().createdBy : auth.uid,
    createdAt: existing.exists
      ? existing.data().createdAt
      : FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
  await quizRef.set(quizData);
  if (quiz.published) {
    await db.collection("announcements").add({
      quizId,
      title: quiz.title,
      subject: quiz.subject,
      message: `A new ${quiz.subject} examination is available.`,
      scheduledStart: quiz.scheduledStart,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  await recordActivity(auth.uid, existing.exists ? "quiz_updated" : "quiz_created", {
    quizId,
    title: quiz.title,
  });
  return { id: quizId };
});

exports.setQuizPublished = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const quizId = String(request.data?.quizId || "");
  const published = request.data?.published;
  if (!quizId || typeof published !== "boolean") {
    throw new HttpsError("invalid-argument", "A quiz and publish status are required.");
  }
  const quizRef = db.collection("quizzes").doc(quizId);
  const quizDoc = await quizRef.get();
  if (!quizDoc.exists) throw new HttpsError("not-found", "Examination not found.");
  const quiz = await getQuizForAdmin(quizDoc);
  if (published && (!quiz.questions.length || quiz.questions.some((question) => question.correctIndex == null))) {
    throw new HttpsError("failed-precondition", "Add valid answer keys before publishing.");
  }
  await quizRef.update({ published, updatedAt: FieldValue.serverTimestamp() });
  if (published) {
    await db.collection("announcements").add({
      quizId,
      title: quiz.title,
      subject: quiz.subject,
      message: `A new ${quiz.subject} examination is available.`,
      scheduledStart: quizDoc.data().scheduledStart || null,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  await recordActivity(auth.uid, published ? "quiz_published" : "quiz_unpublished", {
    quizId,
    title: quiz.title,
  });
  return { published };
});

exports.deleteQuiz = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const quizId = String(request.data?.quizId || "");
  if (!quizId) throw new HttpsError("invalid-argument", "A quiz is required.");
  const quizRef = db.collection("quizzes").doc(quizId);
  const quizDoc = await quizRef.get();
  if (!quizDoc.exists) return { deleted: true };
  const activeAttempts = await db
    .collection("attempts")
    .where("quizId", "==", quizId)
    .where("status", "==", "in_progress")
    .limit(1)
    .get();
  if (!activeAttempts.empty) {
    throw new HttpsError(
      "failed-precondition",
      "This examination cannot be deleted while students are taking it."
    );
  }
  await deleteQuestionCollections(quizId);
  await quizRef.delete();
  await recordActivity(auth.uid, "quiz_deleted", {
    quizId,
    title: quizDoc.data().title,
  });
  return { deleted: true };
});

exports.setStudentDisabled = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const studentId = String(request.data?.studentId || "");
  const disabled = request.data?.disabled;
  if (!studentId || typeof disabled !== "boolean") {
    throw new HttpsError("invalid-argument", "A student and account status are required.");
  }
  const profileRef = db.collection("users").doc(studentId);
  const profile = await profileRef.get();
  if (!profile.exists || profile.data().role !== "student") {
    throw new HttpsError("not-found", "Student not found.");
  }
  await admin.auth().updateUser(studentId, { disabled });
  await profileRef.set({ disabled }, { merge: true });
  await recordActivity(auth.uid, disabled ? "student_disabled" : "student_enabled", {
    studentId,
  });
  return { disabled };
});

exports.startExam = onCall(async (request) => {
  const auth = await requireStudent(request);
  const quizId = String(request.data?.quizId || "");
  if (!quizId) throw new HttpsError("invalid-argument", "An examination is required.");
  const quizRef = db.collection("quizzes").doc(quizId);
  const quizDoc = await quizRef.get();
  if (!quizDoc.exists || !quizDoc.data().published) {
    throw new HttpsError("not-found", "Examination not found.");
  }
  const quiz = quizDoc.data();
  const questions = await loadQuestions(quizId);
  if (!questions.length) {
    throw new HttpsError("failed-precondition", "This examination has no questions.");
  }
  const now = Date.now();
  const attemptId = attemptIdFor(auth.uid, quizId);
  const attemptRef = db.collection("attempts").doc(attemptId);
  const resultRef = db.collection("results").doc(attemptId);
  const previousAttempt = await attemptRef.get();
  if (
    previousAttempt.exists &&
    previousAttempt.data().status === "in_progress" &&
    timestampMillis(previousAttempt.data().expiresAt) <= now
  ) {
    const result = await completeAttempt(auth.uid, attemptId);
    return { status: "submitted", result: studentResult({ ...result, id: attemptId }, result.canReview === true) };
  }
  const scheduledStart = timestampMillis(quiz.scheduledStart);
  const scheduledEnd = timestampMillis(quiz.scheduledEnd);
  if (scheduledStart && now < scheduledStart) {
    throw new HttpsError("failed-precondition", "This examination is not open yet.");
  }
  if (scheduledEnd && now >= scheduledEnd) {
    throw new HttpsError("failed-precondition", "This examination has ended.");
  }

  const legacyResults = await db
    .collection("results")
    .where("studentId", "==", auth.uid)
    .where("quizId", "==", quizId)
    .limit(1)
    .get();
  if (!legacyResults.empty && !(await attemptRef.get()).exists) {
    throw new HttpsError(
      "already-exists",
      "You have already completed this examination."
    );
  }

  let attempt;
  await db.runTransaction(async (transaction) => {
    const [existingAttempt, existingResult] = await Promise.all([
      transaction.get(attemptRef),
      transaction.get(resultRef),
    ]);
    if (existingResult.exists || (existingAttempt.exists && existingAttempt.data().status === "submitted")) {
      throw new HttpsError("already-exists", "You have already completed this examination.");
    }
    if (existingAttempt.exists) {
      attempt = existingAttempt.data();
      if (attempt.status !== "in_progress") {
        throw new HttpsError("failed-precondition", "This attempt is no longer active.");
      }
      if (attempt.allowResume === false) {
        throw new HttpsError("failed-precondition", "Resuming this examination is not permitted.");
      }
      return;
    }

    let order = questions.map((question) => question.id);
    if (quiz.shuffleQuestions) order = shuffle(order);
    const optionOrders = {};
    for (const question of questions) {
      const options = question.options.map((_, index) => index);
      optionOrders[question.id] = quiz.shuffleOptions ? shuffle(options) : options;
    }
    const durationEnd = now + (Number(quiz.durationMinutes) || 30) * 60_000;
    const expiresAt = scheduledEnd ? Math.min(durationEnd, scheduledEnd) : durationEnd;
    attempt = {
      studentId: auth.uid,
      quizId,
      quizTitle: quiz.title,
      status: "in_progress",
      startedAt: Timestamp.fromMillis(now),
      expiresAt: Timestamp.fromMillis(expiresAt),
      questionOrder: order,
      optionOrders,
      answers: {},
      allowResume: quiz.allowResume !== false,
      allowReview: quiz.allowReview === true,
    };
    transaction.create(attemptRef, attempt);
  });

  if (timestampMillis(attempt.expiresAt) <= Date.now()) {
    const result = await completeAttempt(auth.uid, attemptId);
    return { status: "submitted", result: studentResult({ ...result, id: attemptId }, result.canReview === true) };
  }

  return {
    status: "in_progress",
    attemptId,
    title: quiz.title || "Examination",
    subject: quiz.subject || "",
    allowResume: quiz.allowResume !== false,
    expiresAt: timestampMillis(attempt.expiresAt),
    answers: attempt.answers || {},
    feedback: Object.fromEntries(
      Object.entries(attempt.answers || {}).map(([questionId, optionIndex]) => [
        questionId,
        isPresentedAnswerCorrect(questionId, optionIndex, attempt, questions),
      ])
    ),
    questions: attempt.questionOrder.map((questionId) => {
      const question = questions.find((item) => item.id === questionId);
      return publicQuestion(question, attempt.optionOrders[questionId]);
    }),
    resumed: Boolean(attempt.startedAt && attempt.startedAt.toMillis() < now - 1000),
  };
});

exports.saveExamAnswer = onCall(async (request) => {
  const auth = await requireStudent(request);
  const attemptId = String(request.data?.attemptId || "");
  const questionId = String(request.data?.questionId || "");
  const optionIndex = Number(request.data?.optionIndex);
  if (!attemptId || !questionId || !Number.isInteger(optionIndex)) {
    throw new HttpsError("invalid-argument", "A question answer is required.");
  }
  const attemptRef = db.collection("attempts").doc(attemptId);
  let expiresAt;
  let isCorrect;
  await db.runTransaction(async (transaction) => {
    const attemptDoc = await transaction.get(attemptRef);
    if (!attemptDoc.exists || attemptDoc.data().studentId !== auth.uid) {
      throw new HttpsError("not-found", "Examination attempt not found.");
    }
    const attempt = attemptDoc.data();
    const [quizDoc, answerKeyDoc] = await Promise.all([
      transaction.get(db.collection("quizzes").doc(attempt.quizId)),
      transaction.get(
        db
          .collection("quizAnswerKeys")
          .doc(attempt.quizId)
          .collection("answers")
          .doc(questionId)
      ),
    ]);
    if (attempt.status !== "in_progress") {
      throw new HttpsError("failed-precondition", "This examination has already been submitted.");
    }
    expiresAt = timestampMillis(attempt.expiresAt);
    if (expiresAt <= Date.now()) {
      throw new HttpsError("deadline-exceeded", "The examination time has expired.");
    }
    const optionOrder = attempt.optionOrders[questionId];
    if (!optionOrder || optionIndex < 0 || optionIndex >= optionOrder.length) {
      throw new HttpsError("invalid-argument", "Invalid answer choice.");
    }
    let correctIndex = answerKeyDoc.exists
      ? answerKeyDoc.data().correctIndex
      : null;
    if (correctIndex == null && quizDoc.exists) {
      const legacyQuestion = (quizDoc.data().questions || []).find(
        (question, index) =>
          (question.id || `legacy-${index}`) === questionId
      );
      if (legacyQuestion) correctIndex = legacyQuestion.correctIndex;
    }
    if (!Number.isInteger(correctIndex)) {
      throw new HttpsError(
        "failed-precondition",
        "An answer key is not configured for this question."
      );
    }
    isCorrect = optionOrder[optionIndex] === correctIndex;
    transaction.update(attemptRef, {
      answers: { ...attempt.answers, [questionId]: optionIndex },
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return { saved: true, expiresAt, isCorrect };
});

async function completeAttempt(studentId, attemptId) {
  const attemptRef = db.collection("attempts").doc(attemptId);
  const attemptSnapshot = await attemptRef.get();
  if (!attemptSnapshot.exists || attemptSnapshot.data().studentId !== studentId) {
    throw new HttpsError("not-found", "Examination attempt not found.");
  }
  const quizId = attemptSnapshot.data().quizId;
  const quizRef = db.collection("quizzes").doc(quizId);
  const questions = await loadQuestions(quizId);
  const keys = new Map(questions.map((question) => [question.id, question.correctIndex]));
  const resultRef = db.collection("results").doc(attemptId);
  let finalResult;

  await db.runTransaction(async (transaction) => {
    const [attemptDoc, existingResult] = await Promise.all([
      transaction.get(attemptRef),
      transaction.get(resultRef),
    ]);
    if (!attemptDoc.exists || attemptDoc.data().studentId !== studentId) {
      throw new HttpsError("not-found", "Examination attempt not found.");
    }
    if (existingResult.exists) {
      finalResult = existingResult.data();
      return;
    }
    const attempt = attemptDoc.data();
    if (attempt.status !== "in_progress") {
      throw new HttpsError("failed-precondition", "This examination has already been submitted.");
    }
    const timeExpired = timestampMillis(attempt.expiresAt) <= Date.now();

    let score = 0;
    let totalMarks = 0;
    const questionBreakdown = attempt.questionOrder.map((questionId) => {
      const question = questions.find((item) => item.id === questionId);
      const correctIndex = keys.get(questionId);
      const presentedOption = attempt.answers?.[questionId];
      const sourceOption = Number.isInteger(presentedOption)
        ? attempt.optionOrders[questionId][presentedOption]
        : null;
      const isCorrect = sourceOption === correctIndex;
      const marksAwarded = isCorrect ? Number(question.marks) || 1 : 0;
      const marksAvailable = Number(question.marks) || 1;
      score += marksAwarded;
      totalMarks += marksAvailable;
      return {
        questionId,
        question: question.text,
        selectedAnswer:
          presentedOption == null
            ? null
            : question.options[sourceOption],
        correctAnswer:
          Number.isInteger(correctIndex) ? question.options[correctIndex] : null,
        isCorrect,
        marksAwarded,
        marksAvailable,
      };
    });
    const percentage = totalMarks
      ? Math.round((score / totalMarks) * 100)
      : 0;
    const quizDoc = await transaction.get(quizRef);
    const passMark = quizDoc.exists && Number.isFinite(Number(quizDoc.data().passMark))
      ? Number(quizDoc.data().passMark)
      : 50;
    finalResult = {
      studentId,
      quizId,
      quizTitle: attempt.quizTitle,
      score,
      totalMarks,
      totalQuestions: attempt.questionOrder.length,
      percentage,
      grade: gradeForPercentage(percentage),
      passMark,
      passed: percentage >= passMark,
      canReview: quizDoc.exists && quizDoc.data().allowReview === true,
      timeExpired: Boolean(timeExpired),
      completedAt: Timestamp.now(),
    };
    transaction.update(attemptRef, {
      status: "submitted",
      completedAt: Timestamp.now(),
      timeExpired: Boolean(timeExpired),
    });
    transaction.create(resultRef, finalResult);
    transaction.create(db.collection("resultReviews").doc(attemptId), {
      studentId,
      quizId,
      questionBreakdown,
      answers: attempt.answers || {},
      createdAt: Timestamp.now(),
    });
    transaction.create(db.collection("auditLogs").doc(), {
      actorId: studentId,
      action: "exam_submitted",
      details: { quizId, quizTitle: attempt.quizTitle, percentage },
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return finalResult;
}

exports.submitExam = onCall(async (request) => {
  const auth = await requireStudent(request);
  const attemptId = String(request.data?.attemptId || "");
  if (!attemptId) throw new HttpsError("invalid-argument", "An examination attempt is required.");
  const result = await completeAttempt(auth.uid, attemptId);
  return studentResult({ ...result, id: attemptId }, result.canReview === true);
});

exports.autoSubmitExpiredAttempts = onSchedule("every 1 minutes", async () => {
  const expiredAttempts = await db
    .collection("attempts")
    .where("status", "==", "in_progress")
    .where("expiresAt", "<=", Timestamp.now())
    .limit(50)
    .get();

  await Promise.all(
    expiredAttempts.docs.map((attemptDoc) =>
      completeAttempt(attemptDoc.data().studentId, attemptDoc.id)
    )
  );
});
