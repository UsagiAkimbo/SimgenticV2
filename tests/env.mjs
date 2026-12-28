// Headless browser stand-in for the Simgentic modules: jsdom + a no-op 2D canvas.
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!DOCTYPE html><body><canvas id="scene"></canvas><div id="labels"></div></body>', { url: 'https://example.test/' });
const g = globalThis;
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'Node', 'navigator', 'localStorage', 'getComputedStyle', 'Event', 'KeyboardEvent', 'CustomEvent']) { try { g[k] = dom.window[k]; } catch {} }
g.innerWidth = 1280; g.innerHeight = 800; g.devicePixelRatio = 1;
g.requestAnimationFrame = () => 0; g.addEventListener = () => {};
export const drawn = [];
dom.window.HTMLCanvasElement.prototype.getContext = function () {
  const ops = []; drawn.push(ops);
  return new Proxy({ canvas: this, measureText: t => ({ width: String(t).length * 7 }), ops }, { get(t, k) { if (k in t) return t[k]; return (...a) => { ops.push([k, ...a]); }; }, set(t, k, v) { t[k] = v; return true; } });
};
export const fakeRenderer = () => ({ outputColorSpace: '', toneMapping: 0, toneMappingExposure: 1, shadowMap: { enabled: false, type: 0 }, setPixelRatio() {}, setSize() {}, render() {}, info: { render: { calls: 0 } } });
export { dom };
