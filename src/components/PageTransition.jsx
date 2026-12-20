import React from "react";

export default function PageTransition({ children, hidden = false }) {
  return <div className="page-fade-enter min-h-full w-full" style={hidden ? { display: "none" } : undefined}>{children}</div>;
}
