// MSW server setup for Vitest — runs in Node.js (not browser)
import { setupServer } from 'msw/node';
import { handlers } from './handlers.js';

export const server = setupServer(...handlers);
