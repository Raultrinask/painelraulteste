import React from "react";

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    this.setState({ info });
    try {
      if (window.api && typeof window.api.log === "function") {
        const res = window.api.log(
          "error",
          "[" + (info && info.componentStack ? info.componentStack.split("\n")[0] : "?") + "] " + ((error && error.stack) || String(error))
        );
        if (res && typeof res.catch === "function") {
          res.catch(() => {});
        }
      }
    } catch (_) {}
    console.error("ErrorBoundary caught:", error, info);
  }

  reset = () => {
    this.setState({ error: null, info: null });
  };

  render() {
    if (this.state.error) {
      return (
        <div className="p-6">
          <div className="card p-6 bg-[var(--card-background)] border border-[var(--border-color)] rounded-2xl">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-[var(--text-primary)] font-semibold">Algo deu errado nesta página</h2>
                <p className="text-sm text-[var(--text-secondary)] mt-1">
                  Erro: {this.state.error && this.state.error.message ? this.state.error.message : "desconhecido"}
                </p>
              </div>
              <button type="button" className="btn-primary shrink-0" onClick={this.reset}>
                Tentar novamente
              </button>
            </div>
            {this.state.info && (
              <pre className="mt-4 bg-[var(--surface-secondary)] border border-[var(--border-color)] rounded-lg p-3 text-[11px] text-[var(--text-secondary)] font-mono whitespace-pre-wrap max-h-[260px] overflow-auto">
                {this.state.info.componentStack}
              </pre>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
