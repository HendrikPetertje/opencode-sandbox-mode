import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { loadConfigSkill, parseSkill, SKILL_FILE, SKILL_ID } from '../server/config-skill.ts';
import { HOME_DIR, SANDBOX_DIR, SETTINGS_FILE, SHARED_SETTING_KEYS } from '../server/repositories/project-tracked.ts';
import { ENV_MODES, PATH_KINDS } from '../shared/env.ts';
import { NETWORK_IN, NETWORK_OUT } from '../shared/options.ts';

describe('sandbox-project-config skill', () => {
  const skill = loadConfigSkill();

  test('loads, with the id the plugin registers', () => {
    expect(skill?.id).toBe(SKILL_ID);
    expect(skill?.name).toBe('sandbox-project-config');
    expect(skill?.path).toBe(SKILL_FILE);
    expect(skill?.description.length).toBeGreaterThan(40);
    expect(skill?.content.startsWith('# Setting up')).toBe(true);
  });

  test('the description is plain YAML: no `: ` inside the value', () => {
    expect(skill?.description).not.toContain(': ');
  });

  test('parseSkill needs frontmatter with a name and a description', () => {
    expect(parseSkill('# no frontmatter', '/x')).toBeUndefined();
    expect(parseSkill('---\nname: a\n---\nbody', '/x')).toBeUndefined();
    expect(parseSkill('---\nname: a\ndescription: b\n---\nbody\n', '/x')).toMatchObject({
      id: 'a',
      description: 'b',
      content: 'body',
    });
  });

  test('it documents what the code reads: every shared setting, mode and value, and the folder layout', () => {
    const text = readFileSync(SKILL_FILE, 'utf8');
    for (const key of SHARED_SETTING_KEYS) expect(text).toContain(`"${key}"`);
    for (const value of [...NETWORK_OUT, ...NETWORK_IN, ...ENV_MODES]) expect(text).toContain(`\`${value}\``);
    for (const name of [SANDBOX_DIR, SETTINGS_FILE, HOME_DIR]) expect(text).toContain(name);
    for (const option of ['forwardEnv', 'pathDrop', 'pathPrepend', 'pathAppend', 'homeLinks', 'credentialPaths'])
      expect(text).toContain(option);
  });

  test('the JSON example in it is valid and has every shared setting', () => {
    const text = readFileSync(SKILL_FILE, 'utf8');
    const block = /```json\n([\s\S]*?)```/.exec(text)?.[1];
    const example = JSON.parse(block ?? 'null');
    expect(Object.keys(example.settings).sort()).toEqual([...SHARED_SETTING_KEYS].sort());
    expect(Object.keys(example)).toEqual(['settings', 'lists', 'env', 'path']);
    expect(Object.keys(example.path).sort()).toEqual([...PATH_KINDS].sort());
  });
});
