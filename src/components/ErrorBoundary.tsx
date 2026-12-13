import { Component, type ReactNode } from "react";

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error("Module crashed:", error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="m-6 rounded-lg border border-rose-500/30 bg-rose-500/10 p-5 text-sm">
        <div className="font-semibold text-rose-200">This module hit an error</div>
        <div className="mt-1 font-mono text-xs text-rose-200/80">{this.state.error.message}</div>
        <button className="mt-3 rounded-md border border-rose-500/40 px-3 py-1.5 text-xs text-rose-100 hover:bg-rose-500/20" onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </div>
    );
  }
}
