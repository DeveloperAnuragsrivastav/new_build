import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error in Crawlr:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-cream p-6 text-navy">
          <div className="flex max-w-md flex-col items-center rounded-xl bg-white p-8 text-center shadow-lg border border-border">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-warn/10 text-warn">
              <AlertTriangle className="h-7 w-7" />
            </div>
            <h2 className="mb-2 text-xl font-bold tracking-tight">System Diagnostic Triggered</h2>
            <p className="mb-4 text-sm text-navy-dim">
              Crawlr encountered an unexpected UI rendering error. Don't worry, your scraped data remains safe in the database.
            </p>
            {this.state.error && (
              <div className="mb-6 max-h-32 w-full overflow-y-auto rounded-md bg-dark p-3 text-left font-mono text-xs text-cream">
                {this.state.error.toString()}
              </div>
            )}
            <button
              onClick={this.handleReset}
              className="flex items-center gap-2 rounded-lg bg-gold px-5 py-2.5 font-medium text-navy transition-all hover:bg-gold-deep"
            >
              <RefreshCw className="h-4 w-4" />
              Reload Dashboard
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
