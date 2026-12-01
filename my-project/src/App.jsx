
import { BrowserRouter, Routes, Route, Navigate, Link } from "react-router-dom";
import { signOut } from "firebase/auth";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { auth } from "./firebase/config";

import Login from "./pages/Login";
import Register from "./pages/Register";
import AdminDashboard from "./pages/AdminDashboard";
import StudentDashboard from "./pages/StudentDashboard";
import ProtectedRoute from "./components/ProtectedRoute";

function Home() {
  const { user, role, loading, authError } = useAuth();

  if (loading) {
    return (
      <main className="landing-loading" role="status">
        <span className="landing-spinner" aria-hidden="true" />
        Loading your quiz workspace...
      </main>
    );
  }

  if (!user) return <LandingPage />;

  if (authError || !role) {
    return (
      <main className="auth-shell flex min-h-screen items-center justify-center p-4">
        <section className="auth-card w-full max-w-md space-y-4 p-8">
          <h1 className="text-2xl font-bold">Account access unavailable</h1>
          <p className="text-sm text-slate-600" role="alert">
            {authError || "Your account role is not available yet. Please try again."}
          </p>
          <button type="button" className="button button-primary w-full" onClick={() => signOut(auth)}>
            Sign out
          </button>
        </section>
      </main>
    );
  }

  if (role === "admin") return <AdminDashboard />;

  return <StudentDashboard />;
}

function Brand() {
  return (
    <Link className="landing-brand" to="/" aria-label="Quizly home">
      <span className="landing-brand-mark" aria-hidden="true">
        Q
      </span>
      <span>Quizly</span>
    </Link>
  );
}

function LandingPage() {
  return (
    <div className="landing-page">
      <a className="landing-skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="landing-header">
        <div className="landing-header-inner">
          <Brand />
          <nav className="landing-nav" aria-label="Main navigation">
            <a href="#features">Features</a>
            <a href="#how-it-works">How it works</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="landing-header-actions">
            <Link className="landing-signin" to="/login">
              Sign in
            </Link>
            <Link className="landing-button landing-button-primary" to="/register">
              Create account
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content">
        <section className="landing-hero">
          <div className="landing-hero-copy">
            <p className="landing-eyebrow">
              <span aria-hidden="true" />
              A clearer way to check understanding
            </p>
            <h1>
              Make every
              <br />
              question <span>count.</span>
            </h1>
            <p className="landing-hero-description">
              Create focused quizzes, give students instant feedback, and keep
              results together in one simple workspace.
            </p>
            <div className="landing-hero-actions">
              <Link className="landing-button landing-button-primary" to="/register">
                Get started
                <span aria-hidden="true">→</span>
              </Link>
              <Link className="landing-button landing-button-secondary" to="/login">
                Sign in to your account
              </Link>
            </div>
            <p className="landing-note">
              For educators creating quizzes and students taking them.
            </p>
          </div>

          <div className="landing-preview-wrap" aria-label="Quiz experience preview">
            <div className="landing-preview-decoration" aria-hidden="true" />
            <article className="landing-preview">
              <div className="landing-preview-top">
                <div>
                  <p className="landing-preview-label">STUDENT VIEW</p>
                  <h2>Quick knowledge check</h2>
                </div>
                <span className="landing-preview-number">04 / 10</span>
              </div>
              <div className="landing-preview-progress" aria-hidden="true">
                <span />
              </div>
              <p className="landing-preview-question">
                Which part of a plant absorbs most of its water?
              </p>
              <div className="landing-preview-option">The stem</div>
              <div className="landing-preview-option landing-preview-answer">
                <span className="landing-preview-check" aria-hidden="true">
                  ✓
                </span>
                The roots
              </div>
              <div className="landing-preview-option">The leaves</div>
              <div className="landing-preview-feedback">
                <span aria-hidden="true">✓</span>
                Correct! Your answer has been saved.
              </div>
              <div className="landing-preview-footer">
                <span>Answer one question at a time</span>
                <span className="landing-preview-next">
                  Next question <span aria-hidden="true">→</span>
                </span>
              </div>
            </article>
            <div className="landing-preview-caption">
              <span className="landing-caption-dot" aria-hidden="true" />
              A calm, focused experience for learners
            </div>
          </div>
        </section>

        <section className="landing-trust-strip" aria-label="Product highlights">
          <p>Everything you need for a simple quiz workflow</p>
          <div>
            <span>Easy to create</span>
            <span>Clear to complete</span>
            <span>Simple to review</span>
          </div>
        </section>

        <section className="landing-section" id="features">
          <div className="landing-section-heading">
            <p className="landing-eyebrow">MADE FOR THE MOMENT OF LEARNING</p>
            <h2>Less setup. More understanding.</h2>
            <p>
              Keep the experience focused from the first question to the final
              result.
            </p>
          </div>
          <div className="landing-feature-grid">
            <article className="landing-feature-card">
              <span className="landing-feature-icon landing-icon-blue" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none">
                  <path d="M7 4.75h10A2.25 2.25 0 0 1 19.25 7v13L12 16l-7.25 4V7A2.25 2.25 0 0 1 7 4.75Z" />
                  <path d="M9 9h6M9 12h4" />
                </svg>
              </span>
              <h3>Build quizzes with ease</h3>
              <p>
                Add questions and answer choices, mark the correct option, then
                save a draft or publish when it is ready.
              </p>
            </article>
            <article className="landing-feature-card">
              <span className="landing-feature-icon landing-icon-green" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none">
                  <path d="m5 12.5 4.25 4.25L19 7" />
                  <circle cx="12" cy="12" r="9" />
                </svg>
              </span>
              <h3>Give instant feedback</h3>
              <p>
                Students answer one question at a time and see whether their
                choice is correct before moving on.
              </p>
            </article>
            <article className="landing-feature-card">
              <span className="landing-feature-icon landing-icon-gold" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none">
                  <path d="M5 19.25h14M7.5 16V10m4.5 6V5m4.5 11v-4" />
                </svg>
              </span>
              <h3>Keep results in one place</h3>
              <p>
                Students can revisit their scores, while administrators can see
                completed quiz results from their dashboard.
              </p>
            </article>
          </div>
        </section>

        <section className="landing-how" id="how-it-works">
          <div className="landing-how-copy">
            <p className="landing-eyebrow">A SIMPLE FLOW</p>
            <h2>From quiz idea to useful feedback.</h2>
            <p>
              No complicated setup. Create a quiz, let students work through it,
              then review the results.
            </p>
            <Link className="landing-text-link" to="/register">
              Start with an account <span aria-hidden="true">→</span>
            </Link>
          </div>
          <ol className="landing-steps">
            <li>
              <span className="landing-step-number">01</span>
              <div>
                <h3>Create</h3>
                <p>Write questions and add answer choices in the admin area.</p>
              </div>
            </li>
            <li>
              <span className="landing-step-number">02</span>
              <div>
                <h3>Take</h3>
                <p>Students choose an answer, see feedback, and move to Next.</p>
              </div>
            </li>
            <li>
              <span className="landing-step-number">03</span>
              <div>
                <h3>Review</h3>
                <p>Check completed quiz scores from the student or admin view.</p>
              </div>
            </li>
          </ol>
        </section>

        <section className="landing-faq" id="faq">
          <div className="landing-section-heading">
            <p className="landing-eyebrow">GOOD TO KNOW</p>
            <h2>Frequently asked questions</h2>
          </div>
          <div className="landing-faq-list">
            <details>
              <summary>Who can create quizzes?</summary>
              <p>
                Administrator accounts can create quizzes, add questions, and
                publish them for students.
              </p>
            </details>
            <details>
              <summary>How do students answer a quiz?</summary>
              <p>
                Students see one question at a time. After choosing an answer,
                they get immediate correct-or-wrong feedback and can continue.
              </p>
            </details>
            <details>
              <summary>Where can I see quiz scores?</summary>
              <p>
                Students can view their own results, and administrators can
                review completed quiz scores from the admin dashboard.
              </p>
            </details>
          </div>
        </section>

        <section className="landing-cta">
          <div>
            <p className="landing-eyebrow">READY WHEN YOU ARE</p>
            <h2>Make your next quiz a little clearer.</h2>
            <p>Create an account to get started with Quizly.</p>
          </div>
          <Link className="landing-button landing-button-light" to="/register">
            Create your account <span aria-hidden="true">→</span>
          </Link>
        </section>
      </main>

      <footer className="landing-footer">
        <Brand />
        <p>Simple quizzes. Clear feedback. Better learning.</p>
        <div>
          <Link to="/login">Sign in</Link>
          <Link to="/register">Create account</Link>
        </div>
        <span className="landing-copyright">
          © {new Date().getFullYear()} Quizly
        </span>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />

          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRole="admin">
                <AdminDashboard />
              </ProtectedRoute>
            }
          />

          <Route
            path="/student"
            element={
              <ProtectedRoute allowedRole="student">
                <StudentDashboard />
              </ProtectedRoute>
            }
          />

          <Route path="/" element={<Home />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}