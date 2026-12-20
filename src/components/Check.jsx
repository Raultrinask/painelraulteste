import React from "react";

export default function Check({ checked, onChange, label, hint, chip }) {
  return (
    <div className="flex items-start gap-3 py-2.5 group">
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={`check ${checked ? "check-on" : ""}`}
        role="checkbox"
        aria-checked={checked}
        aria-label={label || "Selecionar item"}
      >
        {checked && (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
            <path d="M1 5.2 L4 8 L9 2" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm text-steel-200">{label}</span>
          {chip}
        </div>
        {hint && <p className="text-xs text-steel-400 mt-0.5 leading-relaxed">{hint}</p>}
      </div>
    </div>
  );
}
