import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./globals.css";
import { initMonitoring } from "./lib/monitoring";

initMonitoring();

createRoot(document.getElementById("root")!).render(<App />);
