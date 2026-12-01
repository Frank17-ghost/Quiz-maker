
import { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "../firebase/config";

const AuthContext = createContext();
const ADMIN_EMAILS = (
  import.meta.env.VITE_ADMIN_EMAILS || "admin@quizmaker.com"
)
  .split(",")
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthError("");
      setLoading(true);

      if (currentUser) {
        try {
          const userDoc = await getDoc(doc(db, "users", currentUser.uid));
          const configuredAdmin = ADMIN_EMAILS.includes(
            currentUser.email?.toLowerCase()
          );
          setRole(
            configuredAdmin || userDoc.data()?.role === "admin"
              ? "admin"
              : "student"
          );
        } catch (error) {
          console.error("Could not load user role:", error);
          setRole(null);
          setAuthError("We could not verify your account role. Check your connection or sign out and try again.");
        }
      } else {
        setRole(null);
      }

      setLoading(false);
    });

    return unsubscribe;
  }, []);

  return (
    <AuthContext.Provider value={{ user, role, loading, authError }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext);
}
