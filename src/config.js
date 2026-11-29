const CLOUD_API_URL = 'https://edge.api.flagsmith.com';
const LOCAL_API_URL = 'http://localhost:8000';

const trimSlash = (url) => url.replace(/\/+$/, '');

// Flagsmith Cloud receives events on a separate host, which the SDK uses by default.
// A self-hosted instance using its own database receives them on `<api>/api/`.
export function flagsmithOptions(env) {
  const api = trimSlash(env.VITE_FLAGSMITH_API_URL || (env.PROD ? CLOUD_API_URL : LOCAL_API_URL));
  const eventsApiUrl = env.VITE_FLAGSMITH_EVENTS_URL || (api === CLOUD_API_URL ? null : `${api}/api/`);
  return {
    environmentID: env.VITE_FLAGSMITH_ENVIRONMENT_ID,
    api: `${api}/api/v1/`,
    enableEvents: true,
    ...(eventsApiUrl ? { eventProcessorConfig: { eventsApiUrl } } : {}),
  };
}

// The live demo needs the local checkout API, so static production builds hide it unless enabled.
export function liveDemoEnabled(env) {
  return env.VITE_ENABLE_LIVE_DEMO ? env.VITE_ENABLE_LIVE_DEMO === 'true' : !env.PROD;
}

export function feedbackUrl(env) {
  return /^https:\/\//.test(env.VITE_FEEDBACK_URL || '') ? env.VITE_FEEDBACK_URL : null;
}
