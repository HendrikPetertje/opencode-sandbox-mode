import { exact } from '../../shared/patterns.ts';
import { CHOICES, type Choice } from '../../shared/payload.ts';
import { log } from '../../utils/logs.ts';
import type { Server } from '../context.ts';
import type { AnswerInput, Ask } from '../types.ts';

export const askPayload = (ask: Ask) => ({
  id: ask.id,
  sessionID: ask.sessionID,
  directory: ask.directory,
  target: ask.target,
  command: ask.command,
  deadline: ask.deadline,
  quiet: ask.quiet ?? false,
});

/** The user's answer to a network question: once (allow / reject) or for good (whitelist / blacklist). */
export function answerAsk(s: Server, input: AnswerInput | undefined): { ok: boolean } {
  const { shared, projects, runtimes, emit } = s;
  const choice = input?.choice as Choice;
  const ask = [...shared.asks.values()].find((entry) => entry.id === input?.id);
  log('answer', { id: input?.id, choice, found: !!ask, pending: [...shared.asks.values()].map((entry) => entry.id) });
  if (ask && CHOICES.includes(choice)) {
    shared.asks.delete(`${ask.sessionID}\u0000${ask.target}`);
    const allowed = choice === 'allow' || choice === 'whitelist';
    if (choice === 'allow' || choice === 'reject') {
      runtimes.runtime(ask.sessionID, ask.directory).once.set(ask.target, allowed);
    } else {
      const state = projects.project(ask.directory);
      const list = state.lists[allowed ? 'allow' : 'deny'];
      const pattern = exact(ask.target);
      if (!list.includes(pattern)) list.push(pattern);
      projects.save(state);
    }
    ask.resolve(allowed);
    emit('changed', {});
  }
  return { ok: !!ask };
}
