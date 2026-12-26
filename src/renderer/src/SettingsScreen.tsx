import type { FC } from 'react';
import type { Screen } from './desk';
import { Head } from './Parts';
import './settings.css';

/** What GritShip understood, the mail connections, the services and the project itself. */
export const SettingsScreen: FC<Screen> = () => <Head title="Settings" />;
