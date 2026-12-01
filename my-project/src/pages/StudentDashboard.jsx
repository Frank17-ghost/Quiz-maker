import { signOut } from "firebase/auth";
import {
  addDoc,
  collection,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { auth, db } from "../firebase/config";

export default function StudentDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [quizzes, setQuizzes] = useState([]);
  const [results, setResults] = useState([]);
  const [selectedQuiz, setSelectedQuiz] = useState(null);
  const [answers, setAnswers] = useState({});
  const [answerFeedback, setAnswerFeedback] = useState({});
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [score, setScore] = useState(0);
  const [percentage, setPercentage] = useState(0);
  const [savingResult, setSavingResult] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const publishedQuery = query(
      collection(db, "quizzes"),
      where("published", "==", true)
    );
    return onSnapshot(
      publishedQuery,
      (snapshot) => {
        const publishedQuizzes = snapshot.docs.map((quizDoc) => ({
          id: quizDoc.id,
          ...quizDoc.data(),
        }));
        publishedQuizzes.sort(
          (first, second) =>
            (second.createdAt?.toMillis?.() || 0) -
            (first.createdAt?.toMillis?.() || 0)
        );
        setQuizzes(publishedQuizzes);
      },
      (snapshotError) => setError(snapshotError.message)
    );
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    const studentResultsQuery = query(
      collection(db, "results"),
      where("studentId", "==", user.uid)
    );
    return onSnapshot(
      studentResultsQuery,
      (snapshot) => {
        const studentResults = snapshot.docs.map((resultDoc) => ({
          id: resultDoc.id,
          ...resultDoc.data(),
        }));
        studentResults.sort(
          (first, second) =>
            (second.completedAt?.toMillis?.() || 0) -
            (first.completedAt?.toMillis?.() || 0)
        );
        setResults(studentResults);
      },
      (snapshotError) => setError(snapshotError.message)
    );
  }, [user]);

  const currentQuestion = selectedQuiz?.questions?.[currentQuestionIndex];
  const summary = useMemo(() => {
    const scores = results.map((result) => Number(result.percentage) || 0);
    return {
      completed: results.length,
      average: scores.length
        ? Math.round(scores.reduce((total, value) => total + value, 0) / scores.length)
        : 0,
      highest: scores.length ? Math.max(...scores) : 0,
    };
  }, [results]);

  async function handleLogout() {
    await signOut(auth);
    navigate("/login");
  }

  function startQuiz(quiz) {
    if (!Array.isArray(quiz.questions) || !quiz.questions.length) {
      setError("This quiz has no questions.");
      return;
    }
    setError("");
    setSelectedQuiz(quiz);
    setAnswers({});
    setAnswerFeedback({});
    setCurrentQuestionIndex(0);
    setSubmitted(false);
    setConfirmSubmit(false);
    setScore(0);
    setPercentage(0);
  }

  function answerQuestion(optionIndex) {
    if (!selectedQuiz || !currentQuestion) return;
    if (answers[currentQuestionIndex] !== undefined) return;
    setAnswers((current) => ({ ...current, [currentQuestionIndex]: optionIndex }));
    setAnswerFeedback((current) => ({
      ...current,
      [currentQuestionIndex]: optionIndex === currentQuestion.correctIndex,
    }));
  }

  function requestSubmit() {
    if (!selectedQuiz || savingResult) return;
    if (Object.keys(answers).length !== selectedQuiz.questions.length) {
      setError("Answer every question before submitting.");
      return;
    }
    setConfirmSubmit(true);
  }

  async function confirmQuizSubmission() {
    if (!selectedQuiz || savingResult) return;
    const totalMarks = selectedQuiz.questions.reduce(
      (total, question) => total + (Number(question.marks) || 1),
      0
    );
    const totalScore = selectedQuiz.questions.reduce(
      (total, question, index) =>
        total +
        (answers[index] === question.correctIndex
          ? Number(question.marks) || 1
          : 0),
      0
    );
    setSavingResult(true);
    setError("");
    try {
      await addDoc(collection(db, "results"), {
        quizId: selectedQuiz.id,
        quizTitle: selectedQuiz.title,
        studentId: user.uid,
        studentName: user.displayName || user.email,
        studentEmail: user.email,
        score: totalScore,
        totalMarks,
        totalQuestions: selectedQuiz.questions.length,
        percentage: totalMarks
          ? Math.round((totalScore / totalMarks) * 100)
          : 0,
        completedAt: serverTimestamp(),
      });
      setScore(totalScore);
      setPercentage(
        totalMarks ? Math.round((totalScore / totalMarks) * 100) : 0
      );
      setConfirmSubmit(false);
      setSubmitted(true);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSavingResult(false);
    }
  }

  function closeQuiz() {
    setSelectedQuiz(null);
    setAnswers({});
    setAnswerFeedback({});
    setCurrentQuestionIndex(0);
    setConfirmSubmit(false);
  }

  const totalQuizMarks =
    selectedQuiz?.questions?.reduce(
      (total, question) => total + (Number(question.marks) || 1),
      0
    ) || 0;
  const correctAnswerCount =
    selectedQuiz?.questions?.filter(
      (question, index) => answers[index] === question.correctIndex
    ).length || 0;

  return (
    <div className="dashboard-shell min-h-screen bg-slate-50 p-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-blue-900">Quiz Time</h1>
        <button onClick={handleLogout}>Log Out</button>
      </header>

      <h2 className="text-3xl font-bold">Student Dashboard</h2>
      <p className="mt-2 text-slate-500">
        Welcome, {user?.displayName || user?.email}
      </p>

      {error && (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">
          {error}
        </p>
      )}

      <section className="mt-8 grid gap-4 sm:grid-cols-3">
        {[
          ["Examinations completed", summary.completed],
          ["Average score", `${summary.average}%`],
          ["Highest score", `${summary.highest}%`],
        ].map(([label, value]) => (
          <article key={label} className="border bg-white p-5">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-2 text-2xl font-bold text-blue-900">{value}</p>
          </article>
        ))}
      </section>

      <section className="mt-8 rounded-xl border bg-white p-6">
        <h3 className="text-xl font-semibold">Available quizzes</h3>
        {quizzes.length === 0 ? (
          <p className="mt-3 text-slate-500">No published quizzes are available yet.</p>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {quizzes.map((quiz) => (
              <article key={quiz.id} className="border bg-white p-5">
                <h4 className="text-lg font-semibold">{quiz.title}</h4>
                {quiz.description && (
                  <p className="mt-2 text-sm text-slate-600">{quiz.description}</p>
                )}
                <p className="mt-3 text-sm text-slate-500">
                  {quiz.questions?.length || 0} questions
                </p>
                <button
                  type="button"
                  className="mt-4 rounded-lg bg-blue-900 px-4 py-2 font-semibold text-white"
                  onClick={() => startQuiz(quiz)}
                >
                  Start quiz
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="mt-8 rounded-xl border bg-white p-6">
        <h3 className="text-xl font-semibold">My results</h3>
        {results.length === 0 ? (
          <p className="mt-3 text-slate-500">No completed quizzes yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b bg-slate-50">
                <tr>
                  <th className="p-3">Quiz</th>
                  <th className="p-3">Score</th>
                  <th className="p-3">Completed</th>
                </tr>
              </thead>
              <tbody>
                {results.map((result) => (
                  <tr key={result.id} className="border-b last:border-0">
                    <td className="p-3">{result.quizTitle}</td>
                    <td className="p-3">
                      {result.score}/{result.totalMarks ?? result.totalQuestions} (
                      {result.percentage}%)
                    </td>
                    <td className="p-3 text-sm text-slate-500">
                      {result.completedAt?.toDate?.().toLocaleString() || "Just now"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedQuiz && (
        <div className="exam-overlay">
          {submitted ? (
            <section
              className="result-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="submission-title"
            >
              <span className="result-icon result-icon-complete" aria-hidden="true">
                ✓
              </span>
              <p className="result-eyebrow">QUIZ SUBMITTED</p>
              <h2 id="submission-title">Your result is ready</h2>
              <p className="result-description">
                Your submission has been saved to your results.
              </p>
              <div
                className="result-ring"
                role="img"
                aria-label={`${percentage}% score`}
                style={{ "--result-progress": `${percentage}%` }}
              >
                <span>{percentage}%</span>
              </div>
              <p className="result-score">
                {score}
                <small> / {totalQuizMarks} marks</small>
              </p>
              <div className="result-metrics">
                <div>
                  <strong>
                    {correctAnswerCount}
                    <small>/{selectedQuiz.questions.length}</small>
                  </strong>
                  <span>Correct answers</span>
                </div>
                <div>
                  <strong>{selectedQuiz.questions.length}</strong>
                  <span>Questions completed</span>
                </div>
              </div>
              <button
                type="button"
                className="button button-primary result-close"
                onClick={closeQuiz}
              >
                Back to dashboard
              </button>
            </section>
          ) : (
            <div className="exam-dialog" role="dialog" aria-modal="true" aria-labelledby="quiz-dialog-title">
              <div className="exam-dialog-header">
                <div>
                  <p className="eyebrow">QUIZ IN PROGRESS</p>
                  <h2 id="quiz-dialog-title">{selectedQuiz.title}</h2>
                </div>
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={closeQuiz}
                >
                  Close
                </button>
              </div>

              <div className="exam-dialog-body">
                {selectedQuiz.description && (
                  <p className="muted-copy">{selectedQuiz.description}</p>
                )}
                <div className="question-progress">
                  <div className="question-progress-copy">
                    <span>
                      Question {currentQuestionIndex + 1} of{" "}
                      {selectedQuiz.questions.length}
                    </span>
                    <span>
                      {Object.keys(answers).length} answered
                    </span>
                  </div>
                  <div
                    className="progress-track"
                    role="progressbar"
                    aria-label="Quiz progress"
                    aria-valuemin={0}
                    aria-valuemax={selectedQuiz.questions.length}
                    aria-valuenow={currentQuestionIndex + 1}
                  >
                    <div
                      style={{
                        width: `${
                          ((currentQuestionIndex + 1) /
                            selectedQuiz.questions.length) *
                          100
                        }%`,
                      }}
                    />
                  </div>
                </div>

                <nav className="question-nav-inline" aria-label="Question navigation">
                  {selectedQuiz.questions.map((question, index) => (
                    <button
                      key={question.id || index}
                      type="button"
                      aria-label={`Question ${index + 1}, ${
                        answers[index] !== undefined ? "answered" : "unanswered"
                      }`}
                      aria-current={index === currentQuestionIndex ? "step" : undefined}
                      className={`question-number ${
                        answers[index] !== undefined ? "answered" : ""
                      } ${currentQuestionIndex === index ? "current" : ""}`}
                      onClick={() => setCurrentQuestionIndex(index)}
                    >
                      {index + 1}
                    </button>
                  ))}
                </nav>

                <section className="question-content" aria-live="polite">
                  <p className="question-kicker">
                    QUESTION {String(currentQuestionIndex + 1).padStart(2, "0")}
                  </p>
                  <h3>{currentQuestion.text}</h3>
                  <div className="answer-options" role="group" aria-label="Answer choices">
                    {currentQuestion.options.map((option, optionIndex) => (
                      <button
                        key={optionIndex}
                        type="button"
                        className={`answer-option ${
                          answers[currentQuestionIndex] === optionIndex
                            ? "selected"
                            : ""
                        }`}
                        aria-pressed={answers[currentQuestionIndex] === optionIndex}
                        disabled={answers[currentQuestionIndex] !== undefined}
                        onClick={() => answerQuestion(optionIndex)}
                      >
                        <span className="option-marker">
                          {String.fromCharCode(65 + optionIndex)}
                        </span>
                        <span>{option}</span>
                      </button>
                    ))}
                  </div>
                </section>

                {answerFeedback[currentQuestionIndex] !== undefined && (
                  <p
                    className={`answer-feedback ${
                      answerFeedback[currentQuestionIndex] ? "is-correct" : "is-wrong"
                    }`}
                    role="status"
                  >
                    <span aria-hidden="true">
                      {answerFeedback[currentQuestionIndex] ? "✓" : "×"}
                    </span>
                    {answerFeedback[currentQuestionIndex]
                      ? "Correct answer"
                      : "That answer is not correct"}
                  </p>
                )}

                <div className="exam-controls">
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={currentQuestionIndex === 0}
                    onClick={() =>
                      setCurrentQuestionIndex((index) => Math.max(0, index - 1))
                    }
                  >
                    Previous
                  </button>
                  {currentQuestionIndex < selectedQuiz.questions.length - 1 ? (
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={answers[currentQuestionIndex] === undefined}
                      onClick={() =>
                        setCurrentQuestionIndex((index) => index + 1)
                      }
                    >
                      Next question <span aria-hidden="true">→</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button button-primary submit-quiz-button"
                      disabled={
                        savingResult ||
                        Object.keys(answers).length !==
                          selectedQuiz.questions.length
                      }
                      onClick={requestSubmit}
                    >
                      Review and submit
                    </button>
                  )}
                </div>
              </div>

              {confirmSubmit && (
                <div className="confirm-overlay">
                  <section
                    className="confirm-dialog"
                    role="alertdialog"
                    aria-modal="true"
                    aria-labelledby="confirm-submit-title"
                    aria-describedby="confirm-submit-description"
                  >
                    <span className="confirm-icon" aria-hidden="true">
                      ?
                    </span>
                    <p className="result-eyebrow">FINAL CHECK</p>
                    <h2 id="confirm-submit-title">Submit this quiz?</h2>
                    <p id="confirm-submit-description">
                      You have answered all {selectedQuiz.questions.length} questions.
                      Your result will be saved and the quiz will be marked complete.
                    </p>
                    <div className="confirm-actions">
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={savingResult}
                        onClick={() => setConfirmSubmit(false)}
                      >
                        Keep reviewing
                      </button>
                      <button
                        type="button"
                        className="button button-primary"
                        disabled={savingResult}
                        onClick={confirmQuizSubmission}
                      >
                        {savingResult ? "Submitting..." : "Confirm submission"}
                      </button>
                    </div>
                  </section>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
