/**
 * Tests for web-ui/shared/ink-identity.js (window.AcbInk), shared by the Web Console
 * and the VS Code thread window. The real source is imported as text and executed in jsdom.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import source from '../../../web-ui/shared/ink-identity.js?raw';

let Ink;

beforeAll(() => {
  new Function(source)();
  Ink = window.AcbInk;
});

afterEach(() => {
  delete window.mermaid;
});

describe('AcbInk surface', () => {
  it('is exposed as a frozen object', () => {
    expect(Ink).toBeTruthy();
    expect(Object.isFrozen(Ink)).toBe(true);
    expect(Ink.AGENT_COLOR_COUNT).toBe(8);
  });
});

describe('fnv1a32', () => {
  it('matches the reference FNV-1a 32-bit vectors', () => {
    expect(Ink.fnv1a32('')).toBe(0x811c9dc5);
    expect(Ink.fnv1a32('a')).toBe(0xe40c292c);
    expect(Ink.fnv1a32('foobar')).toBe(0xbf9cf968);
  });

  it('treats null/undefined as an empty string', () => {
    expect(Ink.fnv1a32(undefined)).toBe(0x811c9dc5);
    expect(Ink.fnv1a32(null)).toBe(0x811c9dc5);
  });
});

describe('agentKey', () => {
  it('prefers the id and falls back to the lower-cased, trimmed name', () => {
    expect(Ink.agentKey(' id-1 ', 'Neon')).toBe('id-1');
    expect(Ink.agentKey('', '  Neon ')).toBe('neon');
    expect(Ink.agentKey(null, undefined)).toBe('');
  });
});

describe('globalColorIndex', () => {
  it('is the FNV-1a hash modulo 8', () => {
    expect(Ink.globalColorIndex('agent-a')).toBe(0);
    expect(Ink.globalColorIndex('agent-c')).toBe(6);
    expect(Ink.globalColorIndex('agent-i')).toBe(0);
  });
});

describe('createThreadColorMap', () => {
  // Base slots (FNV-1a % 8): a=0 b=1 c=6 d=7 e=4 f=5 g=2 h=3 i=0 j=1
  it('gives the base slot when it is free and keeps it stable', () => {
    const map = Ink.createThreadColorMap();
    expect(map.colorFor('agent-c')).toBe(6);
    expect(map.colorFor('agent-c')).toBe(6);
    expect(map.has('agent-c')).toBe(true);
    expect(map.has('agent-x')).toBe(false);
  });

  it('linearly probes to the next free slot on collision, in order of first sighting', () => {
    const map = Ink.createThreadColorMap();
    expect(map.colorFor('agent-a')).toBe(0);
    expect(map.colorFor('agent-i')).toBe(1); // base 0 taken
    expect(map.colorFor('agent-b')).toBe(2); // base 1 taken by agent-i
  });

  it('gives eight distinct agents eight distinct slots', () => {
    const map = Ink.createThreadColorMap();
    const keys = ['agent-a', 'agent-i', 'agent-j', 'agent-b', 'agent-c', 'agent-d', 'agent-e', 'agent-f'];
    map.seed(keys);
    const slots = keys.map((k) => map.colorFor(k));
    expect(new Set(slots).size).toBe(8);
  });

  it('falls back to the base slot once all eight slots are used', () => {
    const map = Ink.createThreadColorMap();
    map.seed(['agent-a', 'agent-b', 'agent-c', 'agent-d', 'agent-e', 'agent-f', 'agent-g', 'agent-h']);
    expect(map.colorFor('agent-j')).toBe(1);
  });

  it('returns slot 0 for empty keys without reserving anything', () => {
    const map = Ink.createThreadColorMap();
    expect(map.colorFor('  ')).toBe(0);
    expect(map.colorFor('agent-i')).toBe(0);
  });

  it('reset() forgets all assignments', () => {
    const map = Ink.createThreadColorMap();
    map.seed(['agent-a', 'agent-i']);
    map.reset();
    expect(map.has('agent-a')).toBe(false);
    expect(map.colorFor('agent-i')).toBe(0);
  });
});

describe('colorVar', () => {
  it('wraps indices into 0..7 and defaults non-integers to 0', () => {
    expect(Ink.colorVar(3)).toBe('var(--ink-agent-3)');
    expect(Ink.colorVar(9)).toBe('var(--ink-agent-1)');
    expect(Ink.colorVar(-1)).toBe('var(--ink-agent-7)');
    expect(Ink.colorVar('2')).toBe('var(--ink-agent-0)');
    expect(Ink.colorVar(undefined)).toBe('var(--ink-agent-0)');
  });
});

describe('monogram', () => {
  it.each([
    ['Neon', 'NE'],
    ['Codex Brain', 'CB'],
    ['gpt-5-codex', 'GC'],
    ['CodexBrain', 'CB'],
    ['Нейро Помощник', 'НП'],
    ['🤖 42', 'AG'],
    ['', 'AG'],
    [undefined, 'AG'],
    ['x', 'X'],
  ])('%s -> %s', (name, expected) => {
    expect(Ink.monogram(name)).toBe(expected);
  });
});

describe('avatarElement', () => {
  it('builds an agent avatar with monogram and colour variable', () => {
    const el = Ink.avatarElement({ kind: 'agent', name: 'Codex Brain', colorIndex: 5, className: 'msg-avatar' });
    expect(el.className).toBe('ink-avatar ink-avatar--agent msg-avatar');
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.style.getPropertyValue('--c')).toBe('var(--ink-agent-5)');
    expect(el.querySelector('.ink-avatar__mono').textContent).toBe('CB');
  });

  it('builds a human avatar with the user icon and no monogram', () => {
    const el = Ink.avatarElement({ kind: 'human', name: 'Me' });
    expect(el.className).toBe('ink-avatar ink-avatar--human');
    expect(el.querySelector('svg.ink-icon')).toBeTruthy();
    expect(el.querySelector('.ink-avatar__mono')).toBeNull();
  });

  it('treats an unknown kind as agent', () => {
    expect(Ink.avatarElement({ kind: 'bot', name: 'Neon' }).className).toBe('ink-avatar ink-avatar--agent');
  });
});

describe('avatarHtml', () => {
  it('produces the same structure as avatarElement', () => {
    const host = document.createElement('div');
    host.innerHTML = Ink.avatarHtml({ kind: 'agent', name: 'Neon', colorIndex: 2 });
    const el = host.firstElementChild;
    expect(el.className).toBe('ink-avatar ink-avatar--agent');
    expect(el.getAttribute('style')).toContain('--c: var(--ink-agent-2)');
    expect(el.textContent).toBe('NE');
  });

  it('escapes the extra class name', () => {
    const html = Ink.avatarHtml({ kind: 'agent', name: 'Neon', className: '"><img src=x>' });
    expect(html).not.toContain('<img');
    expect(html).toContain('&quot;&gt;&lt;img src=x&gt;');
  });

  it('renders the human icon', () => {
    expect(Ink.avatarHtml({ kind: 'human' })).toContain('<svg class="ink-icon"');
  });
});

describe('mermaid', () => {
  it('mermaidConfig uses the base theme, strict security and token colours', () => {
    const config = Ink.mermaidConfig();
    expect(config.theme).toBe('base');
    expect(config.securityLevel).toBe('strict');
    expect(config.startOnLoad).toBe(false);
    expect(config.themeVariables.darkMode).toBe(true);
    // No stylesheet in jsdom -> hex fallbacks from ink-tokens.css.
    expect(config.themeVariables.background).toBe('#1f1d1a');
    expect(config.themeVariables.pie1).toBe('#969fd4');
    expect(config.themeVariables.git7).toBe('#c9937a');
    expect(config.themeVariables.cScale3).toBe('#64b5a6');
  });

  it('mermaidConfig is JSON-serialisable (injected into the viewer window)', () => {
    const config = Ink.mermaidConfig();
    expect(JSON.parse(JSON.stringify(config))).toEqual(config);
  });

  it('initMermaid initialises the given instance', () => {
    const lib = { initialize: vi.fn() };
    expect(Ink.initMermaid(lib)).toBe(true);
    expect(lib.initialize).toHaveBeenCalledTimes(1);
    expect(lib.initialize.mock.calls[0][0].theme).toBe('base');
  });

  it('initMermaid falls back to window.mermaid', () => {
    window.mermaid = { initialize: vi.fn() };
    expect(Ink.initMermaid()).toBe(true);
    expect(window.mermaid.initialize).toHaveBeenCalledTimes(1);
  });

  it('initMermaid returns false when mermaid is unavailable', () => {
    expect(Ink.initMermaid()).toBe(false);
    expect(Ink.initMermaid({})).toBe(false);
  });
});
