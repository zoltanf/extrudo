import { FEATURE_TYPES } from '@extrudo/api';
import { readSketch } from '@extrudo/core';
import { describe, expect, it } from 'vitest';
import type { AgentReply } from '../platform/agent';
import { TOOL_NAMES, TOOL_SCHEMAS, type ToolName } from './schemas';
import { fakeContext } from './testing';
import { runTool } from './tools';
import { TOOLS_PAGE_PATH, toolsPage } from './toolsPage';

// The shipped skill (P6-08, ADR-0087 §7), read as text from the desktop app's folder.
const files = import.meta.glob<string>('../../../desktop/skill/extrudo/**/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const file = (path: string) => files[`../../../desktop/skill/extrudo/${path}`] ?? '';

interface Call {
  tool: string;
  args: Record<string, unknown>;
}

/**
 * Every `{ "tool": …, "args": … }` line of the `json` blocks in a page (the tests run them),
 * or of its `jsonc` blocks (shown only: they need a model the tests don't compute).
 */
function calls(text: string, lang: 'json' | 'jsonc' = 'json'): Call[] {
  const blocks = [...text.matchAll(new RegExp(`\`\`\`${lang}\\n([\\s\\S]*?)\`\`\``, 'g'))].map(
    (m) => m[1] ?? '',
  );
  return blocks.flatMap((block) =>
    block
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as Call),
  );
}

describe('the shipped skill (ADR-0087 §7)', () => {
  it('has the Agent Skills frontmatter', () => {
    expect(file('SKILL.md')).toMatch(/^---\nname: extrudo\ndescription: .+\n---\n/);
  });

  it(`has an up-to-date ${TOOLS_PAGE_PATH}`, () => {
    expect(file('references/tools.md') === toolsPage(), 'run pnpm api:generate').toBe(true);
  });

  it('names only tools that exist', () => {
    for (const path of ['SKILL.md', 'references/examples.md']) {
      for (const [, name] of file(path).matchAll(/`([a-z]+_[a-z_]+)`/g)) {
        expect(TOOL_NAMES, `${path}: \`${name}\``).toContain(name);
      }
    }
  });

  it('gives every example call valid input, of a feature type the API has', () => {
    const all = calls(file('references/examples.md'));
    expect(all.length).toBeGreaterThan(20);
    for (const call of all) {
      expect(TOOL_NAMES, call.tool).toContain(call.tool);
      const parsed = TOOL_SCHEMAS[call.tool as ToolName].input.safeParse(call.args);
      expect(parsed.success, JSON.stringify(call)).toBe(true);
      if (call.tool === 'add_feature') expect(FEATURE_TYPES).toContain(call.args.type);
    }
  });

  it('gives the examples that are only shown valid input too', () => {
    const shown = calls(file('references/examples.md'), 'jsonc');
    expect(shown.length).toBeGreaterThan(2);
    for (const call of shown) {
      expect(TOOL_NAMES, call.tool).toContain(call.tool);
      // `<…>` placeholders stand for ids and names an earlier answer gives.
      const parsed = TOOL_SCHEMAS[call.tool as ToolName].input.safeParse(call.args);
      expect(parsed.success, JSON.stringify(call)).toBe(true);
    }
  });

  it('runs both worked examples through the tools without an error', async () => {
    const ctx = fakeContext(undefined);
    const textOf = (reply: AgentReply) => (reply.result.content[0] as { text: string }).text;
    for (const call of calls(file('references/examples.md'))) {
      const host = ctx.current();
      const doc = host?.store.getState().doc;
      const named = (name: string) => {
        const found = doc?.features.find((f) => f.name === name);
        if (!found) throw new Error(`No feature named ${name} for ${JSON.stringify(call)}`);
        return found;
      };
      // `<Name id>`: the id of the feature named Name, as the example says; `<Name curve n>`
      // and `<Name dimension n>`: the n-th curve or dimension get_feature lists for a sketch.
      const args = JSON.parse(
        JSON.stringify(call.args)
          .replace(/<([^<>]+) id>/g, (_, name: string) => named(name).id)
          .replace(/<([^<>]+) (curve|dimension) (\d+)>/g, (_, name: string, kind, n) => {
            const data = readSketch(named(name))?.data;
            const ids = !data
              ? []
              : kind === 'curve'
                ? Object.entries(data.entities)
                    .filter(([, e]) => e.type !== 'point')
                    .map(([id]) => id)
                : Object.keys(data.dimensions);
            const id = ids[Number(n)];
            if (!id) throw new Error(`${name} has no ${kind} ${n} for ${JSON.stringify(call)}`);
            return id;
          }),
      );
      // No solver here: one that keeps every move, so edit_sketch's set runs (it never
      // stores unsolved moves).
      if (host) {
        host.solveSketch = () => ({
          ok: true,
          points: {},
          radii: {},
          status: { dof: 0, entities: {}, over: [] },
        });
      }
      const reply = await runTool(call.tool, args, ctx);
      expect(reply.result.isError, `${call.tool}: ${textOf(reply)}`).toBeUndefined();
    }
    const names = ctx
      .current()
      ?.store.getState()
      .doc.features.map((f) => f.name);
    expect(names).toEqual(['Plate', 'Upright', 'Fillet1', 'Hole A', 'Hole B']);
  });
});
