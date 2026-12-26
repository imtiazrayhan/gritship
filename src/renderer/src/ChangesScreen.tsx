import type { FC } from 'react';
import type { Screen } from './desk';
import { Head } from './Parts';
import './overview.css';

/** The changes that Forge made, and how far each one got. */
export const ChangesScreen: FC<Screen> = () => <Head title="Changes" />;
