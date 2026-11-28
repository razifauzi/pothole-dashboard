import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { USE_MOCKS } from "./config";
import "./index.css";

async function enableMocks(): Promise<void> {
  if (!USE_MOCKS) return;
  const { worker } = await import("./mocks/browser");
  await worker.start({ onUnhandledRequest: "bypass", quiet: true });
}

void enableMocks().then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <h1 className="p-6 text-2xl font-semibold">Pothole Portal</h1>
    </StrictMode>,
  );
});
