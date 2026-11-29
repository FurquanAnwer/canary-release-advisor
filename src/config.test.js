import test from 'node:test';
import assert from 'node:assert/strict';
import { feedbackUrl, flagsmithOptions, liveDemoEnabled } from './config.js';

test('Cloud keeps the SDK default events address', () => {
  for (const env of [{ PROD: true }, { VITE_FLAGSMITH_API_URL: 'https://edge.api.flagsmith.com/' }]) {
    const options = flagsmithOptions(env);
    assert.equal(options.api, 'https://edge.api.flagsmith.com/api/v1/');
    assert.equal(options.enableEvents, true);
    assert.equal('eventProcessorConfig' in options, false);
  }
});

test('local and self-hosted instances send events to their own API', () => {
  assert.equal(flagsmithOptions({}).eventProcessorConfig.eventsApiUrl, 'http://localhost:8000/api/');
  const options = flagsmithOptions({ PROD: true, VITE_FLAGSMITH_API_URL: 'https://flags.example.com' });
  assert.equal(options.eventProcessorConfig.eventsApiUrl, 'https://flags.example.com/api/');
});

test('an explicit events address wins', () => {
  const options = flagsmithOptions({ PROD: true, VITE_FLAGSMITH_EVENTS_URL: 'https://events.example.com/' });
  assert.equal(options.eventProcessorConfig.eventsApiUrl, 'https://events.example.com/');
});

test('live demo is hidden in production unless enabled', () => {
  assert.equal(liveDemoEnabled({}), true);
  assert.equal(liveDemoEnabled({ PROD: true }), false);
  assert.equal(liveDemoEnabled({ PROD: true, VITE_ENABLE_LIVE_DEMO: 'true' }), true);
});

test('feedback link must use https', () => {
  assert.equal(feedbackUrl({}), null);
  assert.equal(feedbackUrl({ VITE_FEEDBACK_URL: 'javascript:alert(1)' }), null);
  assert.equal(feedbackUrl({ VITE_FEEDBACK_URL: 'https://forms.example.com/x' }), 'https://forms.example.com/x');
});
