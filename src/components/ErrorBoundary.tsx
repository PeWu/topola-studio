import { AlertCircle, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { i18n } from '../i18n.js';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Top-level React error boundary preventing unhandled render exceptions from white-screening Studio. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Unhandled Topola Studio UI error:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    const lng = i18n.language || 'en';
    const title = i18n.t('appErrorTitle', { lng });
    const reloadLabel = i18n.t('appReloadBtn', { lng });

    return (
      <div
        role="alert"
        className="flex h-full w-full items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
      >
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-lg dark:border-red-800 dark:bg-slate-900">
          <AlertCircle className="mx-auto h-9 w-9 text-red-500 dark:text-red-400" />
          <h1 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">{title}</h1>
          <p className="mt-1.5 text-xs break-words text-slate-600 dark:text-slate-300">
            {this.state.error.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {reloadLabel}
          </button>
        </div>
      </div>
    );
  }
}
