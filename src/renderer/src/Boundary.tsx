// What shows in place of a screen that cannot be drawn. Without it, React takes the whole page
// away after a fault in one screen, and the window is empty.
import { Component, type ReactNode } from 'react';
import { Head, More } from './Parts';
import { Shell } from './Shell';
import { Outside } from './Sidebar';

interface Props {
  /** What the screen is called. */
  title: string;
  /** True around the whole app. The sidebar is gone with it then, so this draws one. */
  whole?: boolean;
  children: ReactNode;
}

export class Boundary extends Component<Props, { fault: string | null }> {
  override state = { fault: null };

  static getDerivedStateFromError(error: unknown) {
    return { fault: error instanceof Error ? error.message : String(error) };
  }

  override componentDidMount() {
    if (this.props.whole) window.addEventListener('hashchange', this.again);
  }

  override componentWillUnmount() {
    window.removeEventListener('hashchange', this.again);
  }

  /** Draws the screen anew. */
  again = () => {
    if (this.state.fault !== null) this.setState({ fault: null });
  };

  override render() {
    const { title, whole, children } = this.props;
    const { fault } = this.state;
    if (fault === null) return children;
    const shown = (
      <>
        <Head title={title}>
          <button type="button" className="button primary" onClick={this.again}>
            Show it again
          </button>
        </Head>
        <p className="note problem" role="alert">
          GritShip could not show this screen.
        </p>
        <More title="What went wrong">
          <p className="about">{fault}</p>
        </More>
      </>
    );
    return whole ? <Shell side={<Outside at={null} />}>{shown}</Shell> : shown;
  }
}
