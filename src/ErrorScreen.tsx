import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './components/ui/button';

type Props = { children: ReactNode };
type State = { error: Error | null };

/** A render failure shows a readable message instead of a blank window. */
export class ErrorScreen extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Cauldron failed to draw:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <main className="crash">
          <h1>Cauldron hit a problem</h1>
          <p>{this.state.error.message}</p>
          <p className="crash-hint">
            Try reloading Cauldron below, or quit and reopen the app. If it
            happens again, the details are in the console.
          </p>
          <Button type="button" onClick={() => window.location.reload()}>
            Reload Cauldron
          </Button>
        </main>
      );
    }
    return this.props.children;
  }
}
