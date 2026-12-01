import { signOut } from "firebase/auth";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { auth, db } from "../firebase/config";

const emptyQuestion = () => ({
  text: "",
  options: ["", "", "", ""],
  correctIndex: 0,
});

export default function AdminDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [questions, setQuestions] = useState([emptyQuestion()]);
  const [quizzes, setQuizzes] = useState([]);
  const [results, setResults] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const quizzesQuery = query(
      collection(db, "quizzes"),
      orderBy("createdAt", "desc")
    );
    return onSnapshot(
      quizzesQuery,
      (snapshot) =>
        setQuizzes(
          snapshot.docs.map((quizDoc) => ({
            id: quizDoc.id,
            ...quizDoc.data(),
          }))
        ),
      (snapshotError) => setError(snapshotError.message)
    );
  }, []);

  useEffect(() => {
    const resultsQuery = query(
      collection(db, "results"),
      orderBy("completedAt", "desc")
    );
    return onSnapshot(
      resultsQuery,
      (snapshot) =>
        setResults(
          snapshot.docs.map((resultDoc) => ({
            id: resultDoc.id,
            ...resultDoc.data(),
          }))
        ),
      (snapshotError) => setError(snapshotError.message)
    );
  }, []);

  async function handleLogout() {
    await signOut(auth);
    navigate("/login");
  }

  function updateQuestion(index, field, value) {
    setQuestions((current) =>
      current.map((question, questionIndex) =>
        questionIndex === index
          ? { ...question, [field]: value }
          : question
      )
    );
  }

  function updateOption(questionIndex, optionIndex, value) {
    setQuestions((current) =>
      current.map((question, index) =>
        index === questionIndex
          ? {
              ...question,
              options: question.options.map((option, i) =>
                i === optionIndex ? value : option
              ),
            }
          : question
      )
    );
  }

  function resetForm() {
    setTitle("");
    setDescription("");
    setQuestions([emptyQuestion()]);
  }

  async function createQuiz(published) {
    setError("");
    setNotice("");
    if (!title.trim()) {
      setError("Enter a quiz title.");
      return;
    }
    if (
      questions.some(
        (question) =>
          !question.text.trim() ||
          question.options.some((option) => !option.trim())
      )
    ) {
      setError("Complete every question and all four answer options.");
      return;
    }

    setSaving(true);
    try {
      await addDoc(collection(db, "quizzes"), {
        title: title.trim(),
        description: description.trim(),
        questions,
        published,
        createdBy: user?.uid || null,
        createdByName: user?.displayName || user?.email || "Admin",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      resetForm();
      setShowForm(false);
      setNotice(published ? "Quiz published successfully." : "Quiz saved as a draft.");
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  async function togglePublished(quiz) {
    setError("");
    setNotice("");
    try {
      await updateDoc(doc(db, "quizzes", quiz.id), {
        published: !quiz.published,
        updatedAt: serverTimestamp(),
      });
      setNotice(quiz.published ? "Quiz moved to drafts." : "Quiz published.");
    } catch (updateError) {
      setError(updateError.message);
    }
  }

  async function deleteQuiz(quiz) {
    if (!window.confirm(`Delete "${quiz.title}"?`)) return;
    try {
      await deleteDoc(doc(db, "quizzes", quiz.id));
      setNotice("Quiz deleted.");
    } catch (deleteError) {
      setError(deleteError.message);
    }
  }

  return (
    <div className="dashboard-shell min-h-screen bg-slate-50 p-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-blue-900">Quiz Maker Admin</h1>
        <button onClick={handleLogout}>Log Out</button>
      </header>

      <h2 className="text-3xl font-bold">Administrator Dashboard</h2>
      <p className="mt-2 text-slate-500">
        Welcome, {user?.displayName || user?.email}
      </p>

      {(error || notice) && (
        <p
          className={`mt-5 rounded-lg border p-3 ${
            error
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-green-200 bg-green-50 text-green-700"
          }`}
          role="status"
        >
          {error || notice}
        </p>
      )}

      <section className="mt-8 grid gap-4 sm:grid-cols-3">
        {[
          ["Quizzes", quizzes.length],
          ["Published", quizzes.filter((quiz) => quiz.published).length],
          ["Completed attempts", results.length],
        ].map(([label, count]) => (
          <article key={label} className="border bg-white p-5">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-2 text-2xl font-bold text-blue-900">{count}</p>
          </article>
        ))}
      </section>

      <div className="mt-8">
        <button
          type="button"
          className="rounded-lg bg-blue-900 px-4 py-2 font-semibold text-white"
          onClick={() => setShowForm((visible) => !visible)}
        >
          {showForm ? "Close form" : "Create quiz"}
        </button>
      </div>

      {showForm && (
        <section className="mt-5 rounded-xl border bg-white p-5 sm:p-6">
          <h3 className="text-xl font-semibold">Create a new quiz</h3>
          <div className="mt-4 grid gap-3">
            <input
              className="w-full border p-3"
              placeholder="Quiz title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
            <textarea
              className="w-full border p-3"
              placeholder="Description (optional)"
              rows="2"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>

          <div className="mt-5 space-y-4">
            {questions.map((question, questionIndex) => (
              <fieldset key={questionIndex} className="rounded-lg border p-4">
                <div className="flex items-center justify-between gap-3">
                  <legend className="font-semibold">
                    Question {questionIndex + 1}
                  </legend>
                  {questions.length > 1 && (
                    <button
                      type="button"
                      className="text-sm font-semibold text-red-700"
                      onClick={() =>
                        setQuestions((current) =>
                          current.filter((_, index) => index !== questionIndex)
                        )
                      }
                    >
                      Remove
                    </button>
                  )}
                </div>
                <input
                  className="mt-3 w-full border p-3"
                  placeholder="Question text"
                  value={question.text}
                  onChange={(event) =>
                    updateQuestion(questionIndex, "text", event.target.value)
                  }
                />
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {question.options.map((option, optionIndex) => (
                    <label
                      key={optionIndex}
                      className="flex items-center gap-2 rounded border p-2"
                    >
                      <input
                        type="radio"
                        name={`correct-${questionIndex}`}
                        checked={question.correctIndex === optionIndex}
                        onChange={() =>
                          updateQuestion(
                            questionIndex,
                            "correctIndex",
                            optionIndex
                          )
                        }
                      />
                      <input
                        className="w-full border p-2"
                        placeholder={`Answer ${optionIndex + 1}`}
                        value={option}
                        onChange={(event) =>
                          updateOption(
                            questionIndex,
                            optionIndex,
                            event.target.value
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              className="rounded-lg border px-4 py-2 font-semibold"
              onClick={() =>
                setQuestions((current) => [...current, emptyQuestion()])
              }
            >
              Add question
            </button>
            <button
              type="button"
              disabled={saving}
              className="rounded-lg border px-4 py-2 font-semibold disabled:opacity-50"
              onClick={() => createQuiz(false)}
            >
              Save draft
            </button>
            <button
              type="button"
              disabled={saving}
              className="rounded-lg bg-blue-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
              onClick={() => createQuiz(true)}
            >
              {saving ? "Saving..." : "Publish quiz"}
            </button>
          </div>
        </section>
      )}

      <section className="mt-8 rounded-xl border bg-white p-5 sm:p-6">
        <h3 className="text-xl font-semibold">Your quizzes</h3>
        {quizzes.length === 0 ? (
          <p className="mt-3 text-slate-500">No quizzes have been created yet.</p>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {quizzes.map((quiz) => (
              <article key={quiz.id} className="border p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-lg font-semibold">{quiz.title}</h4>
                    <p className="mt-1 text-sm text-slate-500">
                      {quiz.questions?.length || 0} questions
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">
                    {quiz.published ? "Published" : "Draft"}
                  </span>
                </div>
                {quiz.description && (
                  <p className="mt-3 text-sm text-slate-600">{quiz.description}</p>
                )}
                <div className="mt-4 flex gap-4">
                  <button
                    type="button"
                    className="text-sm font-semibold text-blue-800"
                    onClick={() => togglePublished(quiz)}
                  >
                    {quiz.published ? "Move to draft" : "Publish"}
                  </button>
                  <button
                    type="button"
                    className="text-sm font-semibold text-red-700"
                    onClick={() => deleteQuiz(quiz)}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="mt-8 rounded-xl border bg-white p-5 sm:p-6">
        <h3 className="text-xl font-semibold">Student results</h3>
        {results.length === 0 ? (
          <p className="mt-3 text-slate-500">No students have completed a quiz yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b bg-slate-50">
                <tr>
                  <th className="p-3">Student</th>
                  <th className="p-3">Quiz</th>
                  <th className="p-3">Score</th>
                  <th className="p-3">Percentage</th>
                </tr>
              </thead>
              <tbody>
                {results.map((result) => (
                  <tr key={result.id} className="border-b last:border-0">
                    <td className="p-3">
                      <p className="font-semibold">{result.studentName || "Student"}</p>
                      <p className="text-sm text-slate-500">
                        {result.studentEmail || ""}
                      </p>
                    </td>
                    <td className="p-3">{result.quizTitle}</td>
                    <td className="p-3">
                      {result.score} / {result.totalMarks ?? result.totalQuestions}
                    </td>
                    <td className="p-3 font-semibold text-blue-900">
                      {result.percentage}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
