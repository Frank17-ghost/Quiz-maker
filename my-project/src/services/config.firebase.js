import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBHFDHovQqHDvebBmoSw8afp11jniyA9Zc",
  authDomain: "quiz-maker-ef45c.firebaseapp.com",
  projectId: "quiz-maker-ef45c",
  storageBucket: "quiz-maker-ef45c.firebasestorage.app",
  messagingSenderId: "832438883967",
  appId: "1:832438883967:web:fbe66dfbd57d4b7ec0514a"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);