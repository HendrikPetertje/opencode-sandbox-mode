import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The `sandbox-project-config` skill: it walks the user (and the assistant) through writing a project's
 * `.opencode-sandbox` setup. It is registered with OpenCode only while the sandbox is off for the project, because
 * with the sandbox on that folder is read-only for the agent. The text lives in skills/sandbox-project-config/SKILL.md.
 */

export const SKILL_ID = 'sandbox-project-config';
export const SKILL_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'skills', SKILL_ID, 'SKILL.md');

export interface ConfigSkill {
  id: string;
  name: string;
  description: string;
  path: string;
  content: string;
}

/** Frontmatter (`name`, `description`) and body of a SKILL.md. */
export function parseSkill(text: string, path: string): ConfigSkill | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) return undefined;
  const field = (name: string) => new RegExp(`^${name}:\\s*(.+)$`, 'm').exec(match[1])?.[1]?.trim();
  const name = field('name');
  const description = field('description');
  if (!name || !description) return undefined;
  return { id: name, name, description, path, content: match[2].trim() };
}

export function loadConfigSkill(file = SKILL_FILE): ConfigSkill | undefined {
  try {
    return parseSkill(readFileSync(file, 'utf8'), file);
  } catch {
    return undefined;
  }
}
