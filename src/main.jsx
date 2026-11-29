import React from 'react';
import { createRoot } from 'react-dom/client';
import flagsmith from '@flagsmith/flagsmith';
import { FlagsmithProvider } from '@flagsmith/flagsmith/react';
import App from './App.jsx';
import { getOrCreateVisitorId } from './decision.js';
import { flagsmithOptions, liveDemoEnabled } from './config.js';
import './styles.css';
import './motion.css';

const options = flagsmithOptions(import.meta.env);
const { environmentID } = options;
const previewingLive = liveDemoEnabled(import.meta.env) && window.location.hash === '#live';
if (!environmentID && !previewingLive) throw new Error('Set VITE_FLAGSMITH_ENVIRONMENT_ID in .env.local before starting the experiment. In development, use #live to preview checkout telemetry without Flagsmith.');

const visitorId = getOrCreateVisitorId(window.localStorage, () => window.crypto.randomUUID());

const app = <App visitorId={visitorId} />;
createRoot(document.getElementById('root')).render(environmentID ? (
  <FlagsmithProvider
    flagsmith={flagsmith}
    options={{ ...options, identity: visitorId }}
  >
    {app}
  </FlagsmithProvider>,
) : app);
