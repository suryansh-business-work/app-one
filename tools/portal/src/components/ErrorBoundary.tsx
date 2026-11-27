import { Alert, Button } from '@mui/material';
import { Component, type ReactNode } from 'react';

type State = { error: Error | null };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error): void {
    console.error('Portal render error:', error.message);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <Alert
        severity="error"
        action={<Button color="inherit" onClick={() => this.setState({ error: null })}>Retry</Button>}
      >
        This page could not be displayed: {this.state.error.message}
      </Alert>
    );
  }
}
