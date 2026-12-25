import { useState } from 'react';
import { Connect } from './Connect';

export function App() {
  // Nothing in the app works without an AI, so that screen comes first.
  const [step, setStep] = useState<'connect' | 'project'>('connect');

  if (step === 'connect') return <Connect onContinue={() => setStep('project')} />;

  return (
    <main className="empty">
      <h1>Add a project</h1>
      <p>Nothing here yet. This screen will ask for your GitHub repo or your website.</p>
      <button type="button" className="button" onClick={() => setStep('connect')}>
        Back to the AI tools
      </button>
    </main>
  );
}
