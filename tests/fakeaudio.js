// A small stand-in for the Web Audio API that records the nodes made, for
// the audio, music and ambience tests. Not a test file itself.
function fakeContext() {
  const made = [];
  function param(v) {
    return {
      value: v || 0, setValueAtTime(x) { this.value = x; }, linearRampToValueAtTime(x) { this.value = x; },
      exponentialRampToValueAtTime(x) { if (!(x > 0)) throw new Error("exp ramp to " + x); this.value = x; },
      setTargetAtTime() {}, cancelScheduledValues() {}
    };
  }
  function node(kind, extra) {
    const n = Object.assign({ kind, connections: 0, connect() { this.connections++; }, disconnect() {}, start() { this.started = true; }, stop() {} }, extra);
    made.push(n); return n;
  }
  class Ctx {
    constructor() { this.currentTime = 0; this.sampleRate = 8000; this.state = "running"; this.destination = {}; Ctx.last = this; this.made = made; }
    createGain() { return node("gain", { gain: param(1) }); }
    createOscillator() { return node("osc", { type: "", frequency: param(440), detune: param() }); }
    createBiquadFilter() { return node("filter", { type: "", frequency: param(), Q: param() }); }
    createBufferSource() { return node("src", { buffer: null, loop: false, playbackRate: param(1) }); }
    createDynamicsCompressor() { return node("comp", { threshold: param(), ratio: param() }); }
    createStereoPanner() { return node("pan", { pan: param() }); }
    createConvolver() { return node("conv", { buffer: null }); }
    createBuffer(ch, len) { const d = []; for (let i = 0; i < ch; i++) d.push(new Float32Array(len)); return { getChannelData: (i) => d[i] }; }
    resume() {} suspend() {}
  }
  return Ctx;
}

function memStorage(init) {
  const m = Object.assign({}, init);
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, m };
}

module.exports = { fakeContext, memStorage };
