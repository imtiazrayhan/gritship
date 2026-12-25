import { useState } from 'react';
import type { AiState } from '../../shared/ai';
import { AddProject } from './AddProject';
import { Connect } from './Connect';

export function App() {
  // Nothing in the app works without an AI, so that screen comes first. The screen after it
  // gets what was found there.
  const [ai, setAi] = useState<AiState | null>(null);

  if (!ai) return <Connect onContinue={setAi} />;
  return <AddProject ai={ai} onBack={() => setAi(null)} />;
}
