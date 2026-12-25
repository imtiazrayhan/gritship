import { useState } from 'react';
import type { AiState } from '../../shared/ai';
import type { Project } from '../../shared/project';
import { AddProject } from './AddProject';
import { Connect } from './Connect';
import { ProjectScreen } from './ProjectScreen';

export function App() {
  // Nothing in the app works without an AI, so that screen comes first. The screens after it
  // get what was found there.
  const [ai, setAi] = useState<AiState | null>(null);
  const [open, setOpen] = useState<Project | null>(null);

  if (!ai) return <Connect onContinue={setAi} />;
  if (open) return <ProjectScreen project={open} ai={ai} onBack={() => setOpen(null)} />;
  return <AddProject ai={ai} onOpen={setOpen} onBack={() => setAi(null)} />;
}
