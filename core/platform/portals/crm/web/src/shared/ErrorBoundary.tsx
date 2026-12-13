/**
 * Keeps a crash inside one part of a page (a drawer, a card) from blanking the whole page: shows `fallback` instead,
 * and tries again when `resetKey` changes. Built here because `@dashapp/platform-ui` exports none.
 */
import Alert from '@mui/material/Alert';
import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = Readonly<{ children: ReactNode; resetKey?: unknown; fallback?: ReactNode }>;
type State = { failed: boolean; key: unknown };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey === state.key ? null : { failed: false, key: props.resetKey };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.failed) return this.props.fallback ?? <Alert severity="error">This part of the page could not be shown. Reload to try again.</Alert>;
    return this.props.children;
  }
}
