import React from "react";

export default function PageTransition({ children }) {
  return <div className="page-fade-enter min-h-full w-full">{children}</div>;
}
