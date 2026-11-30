import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/public-sans/700.css";
import "@fontsource/public-sans/800.css";
import "@fontsource/atkinson-hyperlegible-next/400.css";
import "@fontsource/atkinson-hyperlegible-next/700.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/700.css";
import "./styles.css";
import { installNetGuard } from "./netguard";
import Clock from "./Clock";

installNetGuard();
createRoot(document.getElementById("root")!).render(<StrictMode><Clock /></StrictMode>);
