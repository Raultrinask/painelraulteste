import { useEffect } from "react";

export function useEscapeKey(active, onEscape) {
  useEffect(() => {
    if (!active || typeof onEscape !== "function") return;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        onEscape(event);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [active, onEscape]);
}
