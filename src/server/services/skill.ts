import { logError } from '../../utils/logs.ts';
import { loadConfigSkill, SKILL_ID } from '../config-skill.ts';
import type { Server } from '../context.ts';
import type { SkillEditor } from '../types.ts';

/**
 * The sandbox-project-config skill helps write a project's .opencode-sandbox folder, which is read-only for the agent
 * while the sandbox is on: so the skill only exists while the sandbox is off for this location's project.
 */
export function transformSkill(s: Server, editor: SkillEditor): void {
  try {
    const present = editor.get(SKILL_ID);
    if (s.projects.project(s.fallbackDir()).settings.enabled) {
      if (present) editor.remove(SKILL_ID);
      return;
    }
    if (present) return;
    const info = loadConfigSkill();
    // The ID, name and path are branded strings in OpenCode's types; ours are the same plain strings.
    if (info) editor.add(info as Parameters<SkillEditor['add']>[0]);
    else logError(`skill ${SKILL_ID} could not be loaded`);
  } catch (error) {
    logError('skill transform', error);
  }
}
